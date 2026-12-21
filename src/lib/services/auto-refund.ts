import { closeMatchingRefundHold } from "@/lib/payments/refund-hold";
import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, like, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, users, walletReservations, walletTransactions } from "@/db/schema";
import { cancelUpstream } from "@/lib/services/fulfillment";
import { flagReconciliation } from "@/lib/services/reconciliation";
import { deliveryWindowMs } from "@/lib/services/registry";
import { confirmNumberRefund } from "@/lib/services/numbers/refund-confirmation";
import { isUndeliveredSingleNumber, SINGLE_NUMBER_WINDOW } from "@/lib/services/refund-policy";

/**
 * Refund single-number orders confirmed not delivered after expiry, and SMS6
 * orders confirmed refunded by the supplier even before the displayed expiry.
 *
 * The order claim, balance increment and ledger entry are one transaction, and
 * every eligibility condition is repeated inside the UPDATE rather than trusted
 * from the initial SELECT — a code arriving mid-sweep, or a concurrent manual
 * refund, must not let an order be credited twice.
 *
 * Upstream cancellation happens *after* the claim commits, never before. The
 * claim re-checks `otpCode IS NULL`, so cancelling first could release a number
 * that had just delivered. A failed cancel is logged and does not block the
 * refund: recovering our cost is our problem, the customer's money is theirs.
 */
export async function processAutoRefunds(limit = 100, deadline = Infinity): Promise<{ refunded: number; cancelled: number }> {

  const noReviewHold = sql`NOT EXISTS (SELECT 1 FROM ${walletReservations} WHERE ${walletReservations.orderId} = ${orders.id} AND ${walletReservations.status} = 'review')`;
  const leaseAvailable = or(isNull(orders.refundCheckedAt), lte(orders.refundCheckedAt, new Date(Date.now() - 90_000)));
  const dueExpired = and(overdueNumbers(), noReviewHold, leaseAvailable);
  // SMS6 can report a supplier refund before our displayed expiry. Only that
  // affirmative result may credit early; a pending/expired read is not enough.
  const earlySms6 = and(undeliveredNumbers(), eq(orders.status, "active"), eq(orders.provider, "fleexa"),
    like(orders.providerRequestId, "sms6:%"), gt(orders.expiresAt, new Date()));
  const dueEarly = and(earlySms6, noReviewHold, leaseAvailable);
  const expired = await db.select().from(orders).where(dueExpired)
    .orderBy(sql`${orders.refundCheckedAt} ASC NULLS FIRST`, orders.createdAt, orders.id).limit(limit);
  // Expired orders take priority; use spare capacity for early supplier refunds.
  const early = expired.length < limit && Date.now() < deadline
    ? await db.select().from(orders).where(dueEarly)
      .orderBy(sql`${orders.refundCheckedAt} ASC NULLS FIRST`, orders.createdAt, orders.id).limit(limit - expired.length)
    : [];
  const candidates = [...expired, ...early];
  let refunded = 0;
  let cancelled = 0;

  for (const candidate of candidates) {
    if (Date.now() >= deadline) break;
    // Belt and braces: the SQL already encodes this, but a future edit to the
    // query should not silently widen what gets an automatic refund.
    if (!isUndeliveredSingleNumber(candidate)) continue;


    try {
      // Mark before network I/O, so an unavailable or slow supplier cannot
      // permanently starve the rest of the queue. This does not claim/refund.
      const [stillEligible] = await db.update(orders).set({ refundCheckedAt: new Date() })
        .where(and(eq(orders.id, candidate.id), or(dueExpired, dueEarly))).returning({ id: orders.id });
      if (!stillEligible) continue;
      const confirmation = await confirmNumberRefund(candidate);
      if (confirmation !== "refundable" && confirmation !== "supplier_refunded") continue;
      const claimed = await db.transaction(async (tx) => {
        const [row] = await tx.update(orders)
          .set({ status: "refunded", refundedAt: new Date(), supplierRefundObservedAt: confirmation === "supplier_refunded" ? new Date() : undefined })
          .where(and(eq(orders.id, candidate.id), noReviewHold,
            confirmation === "supplier_refunded" ? undeliveredNumbers() : overdueNumbers()))
          .returning();
        if (!row) return null;
        if (row.provider !== candidate.provider || row.providerRequestId !== candidate.providerRequestId) throw new Error("Activation changed during refund check");
        if (!Number.isSafeInteger(row.amount) || row.amount <= 0) throw new Error("Invalid order amount");
        const [debit] = await tx.select({ id: walletTransactions.id }).from(walletTransactions).where(and(
          eq(walletTransactions.orderId, row.id), eq(walletTransactions.userId, row.userId),
          eq(walletTransactions.type, "debit"), eq(walletTransactions.amount, row.amount),
        )).limit(1);
        if (!debit) throw new Error("Matching order debit not found; refund requires review");
        const [prior] = await tx.select({ id: walletTransactions.id }).from(walletTransactions).where(and(
          eq(walletTransactions.orderId, row.id), eq(walletTransactions.type, "refund"),
        )).limit(1);
        if (prior) throw new Error("Existing refund requires reconciliation");

        const [user] = await tx.update(users)
          .set({ walletBalance: sql`${users.walletBalance} + ${row.amount}` })
          .where(eq(users.id, row.userId))
          .returning({ balance: users.walletBalance });
        if (!user) throw new Error("Refund user not found");

        await tx.insert(walletTransactions).values({
          userId: row.userId,
          orderId: row.id,
          type: "refund",
          amount: row.amount,
          balanceAfter: user.balance,
          description: `Auto-refund: ${row.productName} (no code)`.slice(0, 200),
          reference: `RFD-${randomBytes(12).toString("hex")}`,
        });
        await closeMatchingRefundHold({ tx, orderId: row.id, userId: row.userId, amount: row.amount });
        return row;
      });

      if (!claimed) continue;
      refunded++;
      if (confirmation === "supplier_refunded") continue;

      try {
        if (await cancelUpstream(claimed)) cancelled++;
        else await flagReconciliation(claimed.id);
      } catch (cancelError) {
        // The customer is already made whole. This is our cost to chase.
        console.error("Auto-refund succeeded but upstream cancel failed", {
          orderId: claimed.id,
          providerRequestId: claimed.providerRequestId,
          error: cancelError instanceof Error ? cancelError.message : String(cancelError),
        });
        // Persisted, not just logged: the customer is made whole and the unit may
        // still be live in their hands, so this has to reach a human.
        await flagReconciliation(claimed.id);
      }
    } catch (error) {
      console.error(`Failed to process refund for order ${candidate.id}:`, error);
    }
  }

  return { refunded, cancelled };
}

function undeliveredNumbers() {
  return and(
    inArray(orders.status, ["active", "expired"]),
    eq(orders.service, "numbers"),
    eq(orders.duration, SINGLE_NUMBER_WINDOW),
    isNull(orders.otpCode),
    isNull(orders.codeReceivedAt),
    isNull(orders.refundedAt),
  );
}

export function overdueNumbers() {
  const cutoff = new Date(Date.now() - deliveryWindowMs("numbers"));
  return and(undeliveredNumbers(),
    or(lte(orders.expiresAt, new Date()), and(isNull(orders.expiresAt), lte(orders.createdAt, cutoff))));
}
