import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, referrals, users, walletTransactions as ledger } from "@/db/schema";

// Called only after a manual refund has committed. Never reclaim spent bonuses
// from cash, later bonuses or reserved funds. Keep the original credit for audit.
export async function reverseUnusedReferral(orderId: string) {
  return db.transaction(async tx => {
    const [reward] = await tx.select().from(referrals).where(and(
      eq(referrals.qualifyingOrderId, orderId), eq(referrals.status, "credited"),
    )).for("update");
    if (!reward) return "none";
    const amount = reward.rewardAmount;
    if (!amount || amount < 0 || !reward.rewardReference?.startsWith("REFL-")) return "review";
    const [order] = await tx.select({ amount: orders.amount }).from(orders).where(and(
      eq(orders.id, orderId), eq(orders.userId, reward.refereeId), eq(orders.status, "refunded"), isNotNull(orders.refundedAt),
      sql`EXISTS (SELECT 1 FROM ${ledger} WHERE ${ledger.orderId} = ${orders.id} AND ${ledger.userId} = ${orders.userId}
        AND ${ledger.type} = 'refund' AND ${ledger.amount} = ${orders.amount})`,
    ));
    if (!order) return "review";
    const [wallet] = await tx.select({ id: users.id }).from(users).where(and(
      eq(users.id, reward.referrerId), eq(users.walletReserved, 0),
      sql`wallet_provenance_known AND referral_credit_balance >= ${amount} AND ${users.walletBalance} >= ${amount}`,
    )).for("update");
    if (!wallet) return "review";
    const [credit] = await tx.select({ id: ledger.id }).from(ledger).where(and(
      eq(ledger.userId, wallet.id), eq(ledger.type, "credit"), eq(ledger.amount, amount),
      eq(ledger.reference, reward.rewardReference), sql`referral_credit_amount = ${amount}`,
      sql`NOT EXISTS (SELECT 1 FROM wallet_transactions spent WHERE spent.user_id = ${ledger.userId}
        AND spent.type = 'debit' AND spent.created_at >= ${ledger.createdAt}
        AND spent.referral_credit_amount IS DISTINCT FROM 0)`,
    ));
    if (!credit) return "review";
    const [updated] = await tx.update(users).set({ walletBalance: sql`${users.walletBalance} - ${amount}` })
      .where(eq(users.id, wallet.id)).returning({ balance: users.walletBalance });
    // Migration 0038 applies this debit against restricted credit first.
    const [entry] = await tx.insert(ledger).values({ userId: wallet.id, amount, type: "debit",
      balanceAfter: updated.balance, description: "Referral reward reversed — qualifying order refunded",
      reference: `REV-${reward.id}` }).returning({ restricted: sql<number>`referral_credit_amount` });
    if (entry.restricted !== amount) throw new Error("Referral reversal requires review");
    await tx.update(referrals).set({ status: "reversed" }).where(eq(referrals.id, reward.id));
    return "reversed";
  });
}
