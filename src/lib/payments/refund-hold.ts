import { and, eq, inArray, sql } from "drizzle-orm";
import { users, walletReservations, RESERVATION_STATUS } from "@/db/schema";

/** Release a hold belonging to the exact credited order, in the refund transaction.
 * A duplicate matching hold rolls the transaction back rather than guessing.
 * No additional wallet credit is created.
 */
export async function closeMatchingRefundHold(input: {
  tx: any; orderId: string; userId: string; amount: number;
}): Promise<boolean> {
  const rows = await input.tx.update(walletReservations)
    .set({ status: RESERVATION_STATUS.released, releasedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(walletReservations.orderId, input.orderId), eq(walletReservations.userId, input.userId),
      eq(walletReservations.amount, input.amount), inArray(walletReservations.status, [RESERVATION_STATUS.held, RESERVATION_STATUS.review])))
    .returning({ id: walletReservations.id });
  if (rows.length === 0) return false;
  if (rows.length !== 1) throw new Error("Multiple matching order holds need reconciliation");
  const [user] = await input.tx.update(users)
    .set({ walletReserved: sql`${users.walletReserved} - ${input.amount}` })
    .where(and(eq(users.id, input.userId), sql`${users.walletReserved} >= ${input.amount}`))
    .returning({ id: users.id });
  if (!user) throw new Error("Refunded order hold does not match wallet reserved balance");
  return true;
}

