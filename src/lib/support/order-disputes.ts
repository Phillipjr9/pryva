import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { orders, supportMessages, supportTickets } from "@/db/schema";
import { issues, remedies } from "./order-issues";

export async function reportOrder(userId: string, input: Record<string, unknown>) {
  const { orderId, issue, remedy } = input;
  if (typeof orderId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(orderId) ||
      typeof issue !== "string" || !Object.hasOwn(issues, issue) || typeof remedy !== "string" || !Object.hasOwn(remedies, remedy)) return null;
  return db.transaction(async tx => {
    const [order] = await tx.select({ reference: orders.reference, status: orders.status, refundedAt: orders.refundedAt,
      warrantyUntil: orders.warrantyUntil }).from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId))).for("update");
    if (!order) return null;
    const [existing] = await tx.select({ id: supportTickets.id, status: supportTickets.status }).from(supportTickets).where(and(
      eq(supportTickets.orderId, orderId), eq(supportTickets.userId, userId)));
    if (existing && !["resolved", "closed"].includes(existing.status)) return { id: existing.id, created: false, subject: "" };
    if ((order.refundedAt || order.status === "refunded") && remedy !== "help") return null;
    const reason = issues[issue as keyof typeof issues][0];
    const request = remedies[remedy as keyof typeof remedies];
    const subject = `${request} · ${reason} · ${order.reference}`;
    const [ticket] = existing ? await tx.update(supportTickets).set({ subject, status: "escalated", priority: "high",
      escalatedAt: new Date(), lastActivityAt: new Date(), resolvedAt: null, closedAt: null, handledBy: null,
    }).where(eq(supportTickets.id, existing.id)).returning({ id: supportTickets.id }) : await tx.insert(supportTickets).values({ userId, orderId, subject, channel: "order", category: "order",
      status: "escalated", escalatedAt: new Date(), priority: "high" }).returning({ id: supportTickets.id });
    const coverage = order.warrantyUntil && !order.refundedAt && order.status === "delivered"
      ? ` Replacement warranty end: ${order.warrantyUntil.toISOString().slice(0, 10)} (UTC).` : "";
    await tx.insert(supportMessages).values({ ticketId: ticket.id, authorRole: "customer", authorUserId: userId,
      body: `Order ${order.reference}: ${reason}. Requested: ${request}.${coverage}` });
    return { id: ticket.id, created: true, subject };
  });
}
