import "server-only";
import { ORDER_PROVIDERS } from "../order-providers";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { orders, walletReservations } from "@/db/schema";
import { reserveWallet, releaseReservation, settleReservation } from "@/lib/payments/reservations";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { reconcileMobile, verifyMobileQuote, type MobileIntent, type MobilePorts } from "./mobile-orders";

function fingerprint(i: MobileIntent) {
  return createHash("sha256").update(JSON.stringify([i.kind, i.network, i.phone, i.totalNgn,
    i.kind === "data" ? i.product : i.amount])).digest("hex");
}

class DuplicateOrder extends Error {}

/** RequestID sent downstream is random, never the customer's idempotency key. */
export function mobileWallet(userId: string, requestId: string): Pick<MobilePorts, "reserveOnce" | "settleOnce"> {
  return {
    async reserveOnce(quote) {
      const { intent } = quote;
      if (financialActionsUnavailable() || !verifyMobileQuote(intent, quote, Date.now())) return null;
      const reference = `MOB-${randomUUID().replaceAll("-", "").slice(0, 28)}`;
      const hash = fingerprint(intent);
      const data = intent.kind === "data";
      const product = intent.kind === "data" ? intent.product : String(intent.amount);
      try {
        const result = await reserveWallet({ userId, requestId, service: intent.kind, amount: intent.totalNgn, fingerprint: hash }, async tx => {
          if (quote.expiresAt <= Date.now()) throw new Error("Mobile quote expired");
          const [order] = await tx.insert(orders).values({
            userId, requestId, reference, requestIntent: hash, service: intent.kind,
            productSlug: `${intent.kind}-${intent.network}-${product}`,
            productName: data ? "Mobile data" : "Airtime",
            planLabel: `${data ? `Bundle ${product}` : `₦${product}`} · ending ${intent.phone.slice(-4)}`,
            region: "Nigeria", duration: "One-time", amount: intent.totalNgn,
            provider: ORDER_PROVIDERS.mobile, providerRequestId: reference, status: "processing",
            reconciliationNote: "Mobile payment reserved. Verify delivery by request ID; never resubmit.",
          }).onConflictDoNothing({ target: [orders.userId, orders.requestId] }).returning({ id: orders.id });
          if (!order) throw new DuplicateOrder();
          return order.id;
        });
        return result.kind === "reserved" ? { requestId: reference, intent } : null;
      } catch (error) {
        if (error instanceof DuplicateOrder) return null;
        throw error;
      }
    },
    async settleOnce(claim, action) {
      if (financialActionsUnavailable()) return false;
      return db.transaction(async tx => {
        const hash = fingerprint(claim.intent);
        const [order] = await tx.select({ id: orders.id }).from(orders).where(and(
          eq(orders.userId, userId), eq(orders.requestId, requestId), eq(orders.provider, ORDER_PROVIDERS.mobile),
          eq(orders.reference, claim.requestId), eq(orders.requestIntent, hash), eq(orders.status, "processing"),
          eq(orders.amount, claim.intent.totalNgn), isNull(orders.refundedAt),
        )).for("update");
        if (!order) return false;
        const [hold] = await tx.select({ id: walletReservations.id }).from(walletReservations).where(and(
          eq(walletReservations.orderId, order.id), eq(walletReservations.userId, userId),
          eq(walletReservations.requestId, requestId), eq(walletReservations.fingerprint, hash),
          eq(walletReservations.amount, claim.intent.totalNgn), eq(walletReservations.status, "held"),
        )).for("update");
        if (!hold) return false;
        const context = { tx, reservationId: hold.id, userId };
        if (action === "capture") {
          const result = await settleReservation({ ...context, amount: claim.intent.totalNgn, orderId: order.id,
            description: claim.intent.kind === "data" ? "Mobile data" : "Airtime", reference: claim.requestId });
          if (result.reservationAlreadyClosed) return false;
        } else if (!(await releaseReservation({ ...context, reason: "Verified mobile reversal" })).released) return false;
        await tx.update(orders).set({ status: action === "capture" ? "delivered" : "failed", reconciliationNote: null }).where(eq(orders.id, order.id));
        return true;
      });
    },
  };
}

/** Re-read unresolved claims after a restart. The authenticated lookup must
 * independently reconstruct the intent; the stored hash checks the recipient
 * without storing the complete phone number. Never POST from recovery. */
export async function recoverMobileOrder(orderId: string, lookup: MobilePorts["lookup"]) {
  if (financialActionsUnavailable()) return "unavailable";
  const [order] = await db.select({ userId: orders.userId, requestId: orders.requestId,
    reference: orders.reference, hash: orders.requestIntent }).from(orders).where(and(
    eq(orders.id, orderId), eq(orders.provider, ORDER_PROVIDERS.mobile), eq(orders.status, "processing"), isNull(orders.refundedAt),
  ));
  if (!order?.requestId) return "not_pending";
  const result = await lookup(order.reference).catch(() => null);
  if (!result || result.requestId !== order.reference || fingerprint(result.intent) !== order.hash) return "review";
  return reconcileMobile({ intent: result.intent, requestId: order.reference }, {
    ...mobileWallet(order.userId, order.requestId), lookup: async () => result,
  });
}
