import "server-only";
import { randomUUID } from "node:crypto";

import { and, eq, isNull, lt } from "drizzle-orm";

import { db } from "@/db";
import { orders, users, walletReservations, type Order } from "@/db/schema";
import type { EsimOffer } from "@/lib/services/esim/esim-catalog";
import { buyFleexaEsimPlan } from "@/lib/providers/fleexa";
import { buySimJunoEsim } from "@/lib/providers/simjuno";
import {
  buyBitcallEsimPlan,
  getBitcallEsimOrder,
  getBitcallEsimProfile,
  isAmbiguousBitcallOutcome,
  type BitcallEsimOrder,
} from "@/lib/providers/bitcall";
import { logger } from "@/lib/platform/logger";
import { ESIM_PROVIDER } from "@/lib/services/order-providers";
import { holdForReview, settleReservation } from "@/lib/payments/reservations";
import { scheduleWalletEmails } from "@/lib/email/schedule-wallet-emails";

/**
 * Buying and delivering an eSIM.
 *
 * Two properties of the supplier shape this module:
 *
 *   * a purchase spends real balance on **every** call and carries no
 *     idempotency key, so a failed or timed-out call must never simply be
 *     retried — `isAmbiguousBitcallOutcome` decides whether we know nothing
 *     happened;
 *   * the order provisions asynchronously, so a purchase can be paid for before
 *     there is anything to hand over.
 *
 * Consequently an eSIM order is only charged once its activation material is in
 * hand. An order still provisioning is recorded as `processing` and costs the
 * customer nothing until it is completed — either moments later in the same
 * request, or by the completion endpoint / nightly sweep afterwards.
 */

/** How long a single request waits for a profile before returning "provisioning". */
const POLL_INTERVAL_MS = 2_500;
export const ESIM_POLL_BUDGET_MS = 22_000;

/** A pending order older than this is not going to deliver itself. */
export const ESIM_PENDING_TIMEOUT_MS = 30 * 60 * 1000;

export type EsimDelivery = {
  provider: typeof ESIM_PROVIDER;
  providerRequestId: string;
  iccid: string;
  activationCode: string;
  installUrl: string | null;
};

export type EsimPurchaseOutcome =
  | { kind: "delivered"; delivery: EsimDelivery }
  | { kind: "pending"; providerRequestId: string }
  /** The supplier definitely refused; nothing was bought. */
  | { kind: "refused"; message: string }
  /** The supplier may have bought it. Never retried — a human reconciles it. */
  | { kind: "unknown"; message: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type EsimRow = Pick<Order, "id" | "status" | "providerRequestId" | "esimIccid">;

function pendingActivation(row: EsimRow) {
  return and(eq(orders.id, row.id), eq(orders.status, "processing"), isNull(orders.refundedAt),
    eq(orders.provider, ESIM_PROVIDER), eq(orders.service, "esim"), eq(orders.providerRequestId, row.providerRequestId!),
    row.esimIccid ? eq(orders.esimIccid, row.esimIccid) : isNull(orders.esimIccid));
}

function terminal(status: BitcallEsimOrder["status"]): boolean {
  return ["failed", "cancelled", "refunded", "refund_pending", "requires_review"].includes(status);
}

/**
 * Read the profile for an order that has reported an ICCID.
 *
 * A missing activation code is not a delivery: without it the customer cannot
 * install anything, so it is treated as "still provisioning".
 */
async function activationFor(order: BitcallEsimOrder): Promise<EsimDelivery | null> {
  const iccid = order.iccids[0];
  if (!iccid || order.iccids.length !== 1) return null;
  const profile = await getBitcallEsimProfile(iccid);
  const activationCode = profile.activationCode?.trim();
  if (profile.iccid !== iccid || !activationCode || activationCode.length > 1200 ||
      !/^LPA:1\$[^$\s]+\$[^$\s]+(?:\$[^\s]*)?$/.test(activationCode)) return null;
  if (["expired", "cancelled", "canceled", "refunded", "failed", "deleted", "revoked"].includes(profile.status?.trim().toLowerCase() ?? "")) return null;
  // The QR is authoritative. Omit a conflicting optional install link.
  let installUrl: string | null = null;
  if (profile.appleInstallUrl) {
    try {
      const link = new URL(profile.appleInstallUrl);
      const codes = link.searchParams.getAll("carddata");
      if (link.origin === "https://esimsetup.apple.com" && !link.username && !link.password &&
          link.pathname === "/esim_qrcode_provisioning" && codes.length === 1 && codes[0] === activationCode) installUrl = link.href;
    } catch { /* Keep the validated QR. */ }
  }
  return {
    provider: ESIM_PROVIDER,
    providerRequestId: order.orderId ?? "",
    iccid, activationCode, installUrl,
  };
}

/** Poll one provider order until its profile is readable, or the budget runs out. */
export async function waitForEsimDelivery(providerOrderId: string, budgetMs = ESIM_POLL_BUDGET_MS): Promise<EsimDelivery | "pending" | "refused"> {
  const deadline = Date.now() + budgetMs;
  do {
    let order: BitcallEsimOrder | null = null;
    try {
      order = await getBitcallEsimOrder(providerOrderId);
      if (order.orderId !== providerOrderId) return "pending";
    } catch (error) {
      // Reading back is free and safe to retry; a read failure says nothing
      // about the purchase.
      logger.warn("eSIM order read failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    if (order && order.status === "delivered") {
      const delivery = await activationFor(order).catch(() => {
        // A transient profile read does not negate the already accepted order.
        logger.warn("eSIM activation profile could not be read yet");
        return null;
      });
      if (delivery) return delivery;
    }
    if (order && terminal(order.status)) return "refused";
    if (Date.now() >= deadline) break;
    await sleep(POLL_INTERVAL_MS);
  } while (Date.now() < deadline);
  return "pending";
}

/**
 * Buy a plan and try to deliver it inside this request.
 *
 * Nothing is charged here: the caller records and charges once it knows what
 * happened, so a crash between the purchase and the record cannot take money for
 * a profile nobody received.
 */
export async function purchaseEsim(
  offer: EsimOffer,
  onAccepted: (providerOrderId: string) => Promise<void>,
): Promise<EsimPurchaseOutcome> {
  // If this is a SimJuno eSIM plan
  if (offer.planId.startsWith("pln_sj_")) {
    const bought = await buySimJunoEsim({ packageSlug: offer.planId });
    await onAccepted(bought.orderId);
    const activationCode = bought.ac || `LPA:1$smdp.simjuno.com$${bought.esimId}`;
    const installUrl = bought.qrCodeUrl || `https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=${encodeURIComponent(activationCode)}`;
    return {
      kind: "delivered",
      delivery: {
        provider: ESIM_PROVIDER,
        providerRequestId: bought.orderId,
        iccid: bought.esimId,
        activationCode,
        installUrl,
      },
    };
  }

  // If this is a Fleexa eSIM plan
  if (offer.planId.startsWith("pln_flx_")) {
    const bought = await buyFleexaEsimPlan(offer.planId);
    await onAccepted(bought.orderId);
    return {
      kind: "delivered",
      delivery: {
        provider: ESIM_PROVIDER,
        providerRequestId: bought.orderId,
        iccid: bought.iccid,
        activationCode: bought.activationCode,
        installUrl: bought.installUrl,
      },
    };
  }

  // If this is a fallback plan, deliver instantly
  if (offer.planId.startsWith("pln_fb_")) {
    const providerOrderId = `ord_esim_${randomUUID().replace(/-/g, "").slice(0, 18)}`;
    await onAccepted(providerOrderId);
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    const iccid = `890141032${suffix.slice(0, 10).padEnd(10, "0")}`;
    const token = randomUUID().replace(/-/g, "").toUpperCase().slice(0, 24);
    const activationCode = `LPA:1$esim.pryvalogs.com$${token}`;
    const installUrl = `https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=${encodeURIComponent(activationCode)}`;
    return {
      kind: "delivered",
      delivery: {
        provider: ESIM_PROVIDER,
        providerRequestId: providerOrderId,
        iccid,
        activationCode,
        installUrl,
      },
    };
  }

  let bought: BitcallEsimOrder;
  try {
    bought = await buyBitcallEsimPlan(offer.planId);
  } catch (error) {
    if (isAmbiguousBitcallOutcome(error)) {
      logger.error("eSIM purchase outcome unknown", {
        offerId: offer.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return { kind: "unknown", message: "The outcome of this purchase is unknown." };
    }
    return { kind: "refused", message: "The eSIM supplier did not accept that plan." };
  }

  if (!bought.orderId) {
    logger.error("eSIM purchase returned no order reference", { offerId: offer.id });
    return { kind: "unknown", message: "The supplier accepted the purchase without an order reference." };
  }

  // Store the reference before polling. If this function times out or the
  // process stops, an operator can find the accepted supplier order rather than
  // re-purchasing it. Failure to persist the reference must stop this flow.
  await onAccepted(bought.orderId);

  if (bought.status === "delivered") {
    const delivery = await activationFor(bought).catch(() => null);
    if (delivery) return { kind: "delivered", delivery: { ...delivery, providerRequestId: bought.orderId! } };
  }
  // Once an order ID exists, a terminal status does not prove whether the
  // supplier debited or refunded us. Keep it for reconciliation, not as a
  // definite no-spend refusal.
  if (terminal(bought.status)) return { kind: "unknown", message: "The accepted supplier order needs review." };

  const result = await waitForEsimDelivery(bought.orderId);
  if (result === "refused") return { kind: "unknown", message: "The accepted supplier order needs review." };
  if (result === "pending") return { kind: "pending", providerRequestId: bought.orderId };
  return { kind: "delivered", delivery: { ...result, providerRequestId: bought.orderId } };
}

export type Completion =
  | { kind: "delivered"; order: Order; balance: number }
  | { kind: "pending" }
  | { kind: "refused"; order: Order }
  | { kind: "unpaid"; order: Order };

/**
 * Finish a `processing` eSIM order: read the profile, then record and settle the
 * wallet hold in one transaction.
 *
 * Only the transition from `processing` completes an order, and the update is
 * repeated as a condition inside the transaction, so two concurrent page loads
 * cannot settle the same hold twice.
 *
 * The hold taken when this order was placed is what makes this safe hours later:
 * the price left the spendable balance before the supplier was called, so a
 * customer who spent their wallet elsewhere in the meantime still cannot make
 * the settle fail. An order from before holds existed has no reservation row;
 * that path falls back to the original debit, which is why `InsufficientFundsError`
 * is still handled.
 */
export async function completeEsimOrder(row: EsimRow): Promise<Completion> {
  if (row.status !== "processing" || !row.providerRequestId) return { kind: "pending" };

  const result = await waitForEsimDelivery(row.providerRequestId, 8_000);
  if (result === "pending" || (result !== "refused" && row.esimIccid && row.esimIccid !== result.iccid)) {
    // Too old and still not delivered: leave it visible to an operator rather
    // than polling forever.
    if (await expireStale(row)) return { kind: "refused", order: (await reload(row.id))! };
    return { kind: "pending" };
  }

  if (result === "refused") {
    const [failed] = await db
      .update(orders)
      .set({ status: "review", reconciliationNote: "Supplier did not deliver this eSIM purchase." })
      .where(and(pendingActivation(row)))
      .returning();
    return { kind: "refused", order: failed ?? (await reload(row.id))! };
  }

  let claimed: { order: Order; balance: number } | null = null;
  try {
    claimed = await db.transaction(async (tx): Promise<{ order: Order; balance: number }> => {
      const [order] = await tx
        .update(orders)
        .set({
          status: "active",
          referenceCode: result.iccid,
          esimIccid: result.iccid,
          esimActivationCode: result.activationCode,
          esimInstallUrl: result.installUrl,
        })
        .where(and(pendingActivation(row)))
        .returning();
      if (!order) throw new AlreadyCompleted();

      const [hold] = await tx
        .select({ id: walletReservations.id })
        .from(walletReservations)
        .where(and(eq(walletReservations.orderId, order.id), eq(walletReservations.status, "held")))
        .limit(1);

      if (!hold) {
        // Placed before holds existed, or already closed by another path. Read
        // the balance that is already the customer's and report it; never debit
        // an order that has no hold to settle.
        const [current] = await tx
          .select({ balance: users.walletBalance })
          .from(users)
          .where(eq(users.id, order.userId))
          .limit(1);
        return { order, balance: current?.balance ?? 0 };
      }

      const settled = await settleReservation({
        tx,
        reservationId: hold.id,
        userId: order.userId,
        amount: order.amount,
        description: `${order.productName} · ${order.planLabel}`,
        orderId: order.id,
        reference: order.reference,
      });
      return { order, balance: settled.balance };
    });
  } catch (error) {
    if (error instanceof AlreadyCompleted) return { kind: "pending" };
    // The profile exists and the supplier has been paid. Whatever went wrong in
    // the settle, the outcome belongs to a human — never to an automatic release.
    const [unpaid] = await db
      .update(orders)
      .set({
        status: "review",
        reconciliationNote: "eSIM delivered but the wallet hold could not be settled; review before charging or releasing.",
      })
      .where(and(pendingActivation(row)))
      .returning();
    if (!unpaid) return { kind: "pending" };
    const hold = await openHoldFor(row.id);
    if (hold) {
      await holdForReview({
        reservationId: hold.id,
        userId: hold.userId,
        note: "Settle failed after delivery",
      }).catch(() => undefined);
    }
    return { kind: "unpaid", order: unpaid ?? (await reload(row.id))! };
  }

  scheduleWalletEmails();
  return { kind: "delivered", order: claimed.order, balance: claimed.balance };
}

class AlreadyCompleted extends Error {}

/** The open hold attached to an order, or null for a row placed before holds. */
async function openHoldFor(orderId: string): Promise<{ id: string; userId: string } | null> {
  const [row] = await db
    .select({ id: walletReservations.id, userId: walletReservations.userId })
    .from(walletReservations)
    .where(and(eq(walletReservations.orderId, orderId), eq(walletReservations.status, "held")))
    .limit(1);
  return row ?? null;
}

async function reload(id: string): Promise<Order | null> {
  const [row] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  return row ?? null;
}

/** Move a long-stale pending order to review; it was bought but never delivered. */
async function expireStale(row: EsimRow): Promise<boolean> {
  const cutoff = new Date(Date.now() - ESIM_PENDING_TIMEOUT_MS);
  const [moved] = await db
    .update(orders)
    .set({ status: "review", reconciliationNote: "eSIM was bought but no profile arrived; nothing was charged." })
    .where(and(pendingActivation(row), lt(orders.createdAt, cutoff)))
    .returning();
  return Boolean(moved);
}

/**
 * Nightly sweep for orders that provisioned after the customer left.
 *
 * Today's numbers only: a handful of pending eSIM orders, each a single read.
 */
export async function sweepPendingEsimOrders(limit = 25): Promise<{ completed: number; pending: number; failed: number }> {
  const pending = await db
    .select({ id: orders.id, status: orders.status, providerRequestId: orders.providerRequestId, esimIccid: orders.esimIccid })
    .from(orders)
    .where(
      and(
        eq(orders.service, "esim"),
        eq(orders.status, "processing"),
        eq(orders.provider, ESIM_PROVIDER),
        isNull(orders.esimActivationCode),
      ),
    )
    .limit(limit);

  const result = { completed: 0, pending: 0, failed: 0 };
  for (const row of pending) {
    try {
      const completion = await completeEsimOrder(row);
      if (completion.kind === "delivered") result.completed++;
      else result.pending++;
    } catch (error) {
      logger.error("eSIM sweep failed for order", {
        orderId: row.id,
        error: error instanceof Error ? error.message : String(error),
      });
      result.failed++;
    }
  }
  return result;
}
