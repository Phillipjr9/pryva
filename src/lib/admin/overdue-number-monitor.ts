import "server-only";
import { count } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { overdueNumbers } from "@/lib/services/auto-refund";

/**
 * Read the whole overdue queue, not only recent orders. A missing code is not
 * proof that a customer was charged or that a refund is due: some rows have
 * holds or unknown supplier outcomes. The operator must check the evidence.
 */
export async function overdueNumberCount(): Promise<number> {
  const [result] = await db.select({ total: count() }).from(orders).where(overdueNumbers());
  return Number(result?.total ?? 0);
}
