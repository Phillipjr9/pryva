import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentTopups, TOPUP_STATUS, users, walletTransactions } from "@/db/schema";
import { scheduleWalletEmails } from "@/lib/email/schedule-wallet-emails";

export type TopUpOutcome = "credited" | "duplicate" | "mismatch";

/**
 * Complete a wallet top-up exactly once.
 *
 * The single place money enters a wallet. Both the Paystack webhook and the
 * browser-callback verification call it, so there is no second, divergent
 * credit path — a payment confirmed twice (or retried by Paystack) credits once.
 *
 * The conditional update (`… WHERE status = 'pending'`) serializes concurrent
 * deliveries: only the first transition wins, and the status change, the balance
 * credit and the ledger row commit or roll back together.
 */
export async function completeTopUp(input: {
  reference: string;
  userId: string;
  amount: number;
  fees?: unknown;
  gross?: unknown;
}): Promise<TopUpOutcome> {
  const { reference, userId, amount } = input;

  // Evidence only: never change the amount credited or reject a valid deposit for missing fee data.
  const { fees, gross } = input;
  const reportedFeeKobo = typeof fees === "number" && Number.isSafeInteger(fees) && fees >= 0 &&
    typeof gross === "number" && Number.isSafeInteger(gross) && gross >= amount * 100 && fees <= gross && fees <= 2147483647 ? fees : null;
  const outcome = await db.transaction(async (tx) => {
    // Read the name inside the transaction, before the credit, so the value
    // frozen onto the deposit is the one that held when the money arrived. It is
    // a profile-name reference, not independent verification of the payer. It is written
    // only on the pending -> completed transition, so a duplicate callback cannot
    // overwrite it with a name edited in between.
    const [accountHolder] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const [topup] = await tx
      .update(paymentTopups)
      .set({
        status: TOPUP_STATUS.completed,
        paidAt: new Date(),
        reportedFeeKobo,
        payerName: accountHolder?.name.trim() || null,
      })
      .where(
        and(
          eq(paymentTopups.reference, reference),
          eq(paymentTopups.userId, userId),
          eq(paymentTopups.amount, amount),
          eq(paymentTopups.status, TOPUP_STATUS.pending),
        ),
      )
      .returning();

    if (!topup) {
      const [previous] = await tx
        .select()
        .from(paymentTopups)
        .where(eq(paymentTopups.reference, reference))
        .limit(1);

      if (previous?.status === TOPUP_STATUS.completed && previous.userId === userId && previous.amount === amount) {
        if (previous.reportedFeeKobo == null && reportedFeeKobo !== null) {
          await tx.update(paymentTopups).set({ reportedFeeKobo }).where(and(
            eq(paymentTopups.reference, reference), eq(paymentTopups.userId, userId), eq(paymentTopups.amount, amount),
            eq(paymentTopups.status, TOPUP_STATUS.completed), sql`${paymentTopups.reportedFeeKobo} is null`,
          ));
        }
        return "duplicate" as const;
      }

      return "mismatch" as const;
    }

    const [updatedUser] = await tx
      .update(users)
      .set({ walletBalance: sql`${users.walletBalance} + ${amount}` })
      .where(eq(users.id, userId))
      .returning({ balance: users.walletBalance });

    if (!updatedUser) throw new Error("Top-up user not found");

    await tx.insert(walletTransactions).values({
      userId,
      type: "credit",
      amount,
      balanceAfter: updatedUser.balance,
      description: "Paystack wallet top-up",
      reference,
    });

    return "credited" as const;
  });
  // Also drain on a duplicate callback: a previous response may have been lost
  // after the ledger and its outbox row committed.
  if (outcome !== "mismatch") scheduleWalletEmails();
  return outcome;
}
