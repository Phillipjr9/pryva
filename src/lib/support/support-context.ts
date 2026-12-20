import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, paymentTopups, users, withdrawals } from "@/db/schema";

/** Live, bounded context for an authorised support operator. Never reads credentials,
 * verification codes, inbox contents, payment card details or delivery payloads. */
export async function getSupportContext(userId: string, linkedOrderId: string | null, customerMessages: string[] = []) {
  // Exact references only; a mention is evidence, not proof of the issue.
  const mentioned = [...new Set(customerMessages.slice(-20).flatMap(body =>
    (body.slice(0, 8000).match(/\b(?:PRY|PRX|ESIM|TOP|TOPUP|WD|SCH|CODE|STARS)-[a-z0-9-]+\b/gi) ?? []).map(ref => ref.toLowerCase()),
  ))].slice(0, 10);
  const orderFields = { id: orders.id, reference: orders.reference, productName: orders.productName,
    service: orders.service, amount: orders.amount, status: orders.status, createdAt: orders.createdAt };
  const [accounts, recentOrders, topUps, recentWithdrawals, linkedOrders, mentionedOrders] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
    db.select(orderFields).from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(8),
    db.select({ reference: paymentTopups.reference, amount: paymentTopups.amount, status: paymentTopups.status, createdAt: paymentTopups.createdAt })
      .from(paymentTopups).where(eq(paymentTopups.userId, userId)).orderBy(desc(paymentTopups.createdAt)).limit(5),
    db.select({ reference: withdrawals.reference, amount: withdrawals.amount, status: withdrawals.status, createdAt: withdrawals.createdAt })
      .from(withdrawals).where(eq(withdrawals.userId, userId)).orderBy(desc(withdrawals.createdAt)).limit(5),
    linkedOrderId ? db.select(orderFields).from(orders).where(and(eq(orders.userId, userId), eq(orders.id, linkedOrderId))).limit(1) : Promise.resolve([]),
    mentioned.length ? db.select(orderFields).from(orders).where(and(eq(orders.userId, userId), inArray(sql`lower(${orders.reference})`, mentioned))).limit(10) : Promise.resolve([]),
  ]);
  return { account: accounts[0] ?? null, linkedOrder: linkedOrders[0] ?? null, mentionedOrders, recentOrders, topUps, withdrawals: recentWithdrawals };
}
