import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, walletReservations, walletTransactions } from "@/db/schema";
import { closeHoldForRefund } from "@/lib/payments/reservations";

/** Release only a demonstrably redundant hold: one exact paid-and-refunded order.
 * No credit is issued. Ambiguous, mismatched or duplicate records are left alone.
 */
export async function releaseRefundedOrderHolds(limit = 100): Promise<number> {
  const candidates = await db.select({ orderId: orders.id }).from(orders)
    .innerJoin(walletReservations, and(eq(walletReservations.orderId, orders.id), inArray(walletReservations.status, ["held", "review"])))
    .where(and(eq(orders.status, "refunded"), isNotNull(orders.refundedAt),
      sql`${walletReservations.userId} = ${orders.userId} AND ${walletReservations.amount} = ${orders.amount}`,
      sql`(SELECT count(*) FROM ${walletReservations} r WHERE r.order_id = ${orders.id} AND r.status IN ('held', 'review')) = 1`,
      sql`(SELECT count(*) FROM ${walletTransactions} t WHERE t.order_id = ${orders.id} AND t.type = 'debit') = 1`,
      sql`(SELECT count(*) FROM ${walletTransactions} t WHERE t.order_id = ${orders.id} AND t.type = 'refund') = 1`,
      sql`EXISTS (SELECT 1 FROM ${walletTransactions} t WHERE t.order_id = ${orders.id} AND t.user_id = ${orders.userId} AND t.type = 'debit' AND t.amount = ${orders.amount})`,
      sql`EXISTS (SELECT 1 FROM ${walletTransactions} t WHERE t.order_id = ${orders.id} AND t.user_id = ${orders.userId} AND t.type = 'refund' AND t.amount = ${orders.amount})`))
    .orderBy(orders.refundedAt, orders.id).limit(limit);
  let released = 0;
  for (const { orderId } of candidates) {
    const changed = await db.transaction(async tx => {
      // All decisions are re-read under locks; the order lock serializes refund/settlement decisions.
      const [order] = await tx.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.status, "refunded"), isNotNull(orders.refundedAt))).for("update");
      if (!order || !Number.isSafeInteger(order.amount) || order.amount <= 0) return false;
      const holds = await tx.select().from(walletReservations).where(and(eq(walletReservations.orderId, order.id), inArray(walletReservations.status, ["held", "review"]))).for("update");
      if (holds.length !== 1 || holds[0].userId !== order.userId || holds[0].amount !== order.amount) return false;
      const entries = await tx.select().from(walletTransactions).where(and(eq(walletTransactions.orderId, order.id), inArray(walletTransactions.type, ["debit", "refund"])));
      const debits = entries.filter(entry => entry.type === "debit");
      const refunds = entries.filter(entry => entry.type === "refund");
      if (debits.length !== 1 || refunds.length !== 1 || ![...debits, ...refunds].every(entry => entry.userId === order.userId && entry.amount === order.amount)) return false;
      const result = await closeHoldForRefund({ tx, orderId: order.id });
      if (!result.closed || result.userId !== order.userId || result.amount !== order.amount) throw new Error("Refunded hold changed during recovery");
      return true;
    });
    if (changed) released++;
  }
  return released;
}
