import { and, count, desc, eq, ne, sql } from "drizzle-orm";

import { db } from "@/db";
import { supportMessages, supportTickets, users } from "@/db/schema";
import { sendSupportAlertForTicket } from "@/lib/email/contact-message-email";
import { sendSupportTranscriptEmail } from "@/lib/email/support-transcript-email";
import { logger } from "@/lib/platform/logger";
import { notifyAdminsOfNewMessage, notifyUserOfChatReply } from "@/lib/notifications/chat-notifications";

import type { SupportCategory, SupportPriority, SupportStatus } from "./ai-support/types";

/**
 * The support ticket, as data.
 *
 * Nothing in here decides anything: it reads and writes threads, and enforces
 * the two invariants that matter — a ticket belongs to exactly one customer, and
 * every read of a customer's ticket is scoped to that customer. The assistant's
 * judgement lives in `ai-support/engine.ts`; this file is the shelf it stands on.
 */

export type TicketRow = typeof supportTickets.$inferSelect;
export type TicketMessageRow = typeof supportMessages.$inferSelect;

const MAX_SUBJECT = 160;
const MAX_BODY = 8_000;

export function isValidTicketBody(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 2 && value.length <= MAX_BODY;
}

/**
 * A subject line the customer did not have to type.
 *
 * The first sentence, trimmed to something a queue can show. Deliberately not
 * "Support request #4" — the operator scanning twenty of those learns nothing.
 */
export function subjectFromBody(body: string): string {
  const firstLine = body.trim().split(/\n/)[0] ?? "";
  const firstSentence = firstLine.split(/(?<=[.!?])\s/)[0] ?? firstLine;
  const trimmed = firstSentence.trim();
  if (trimmed.length <= MAX_SUBJECT) return trimmed || "Support request";
  return `${trimmed.slice(0, MAX_SUBJECT - 1).trimEnd()}…`;
}

export async function createTicket(input: {
  userId: string;
  body: string;
  subject?: string;
  channel?: "dashboard" | "contact";
}): Promise<{ ticket: TicketRow; message: TicketMessageRow }> {
  const body = input.body.trim();
  const subject = (input.subject?.trim() || subjectFromBody(body)).slice(0, MAX_SUBJECT);

  const [ticket] = await db
    .insert(supportTickets)
    .values({
      userId: input.userId,
      subject,
      status: "open",
      priority: "normal",
      channel: input.channel ?? "dashboard",
      lastActivityAt: new Date(),
    })
    .returning();

  const [message] = await db
    .insert(supportMessages)
    .values({ ticketId: ticket.id, authorRole: "customer", authorUserId: input.userId, body })
    .returning();

  // Contact form messages bypass the AI assistant and alert operators immediately.
  // Dashboard AI support chat messages do not alert admins on the first message;
  // instead, if the AI cannot resolve the request, it will notify admins upon escalation.
  if (input.channel === "contact") {
    try {
      const [customer] = await db
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      await sendSupportAlertForTicket({
        ticketId: ticket.id,
        subject,
        userName: customer?.name ?? "Customer",
        userEmail: customer?.email ?? "unknown@example.com",
        message: body,
        createdAt: new Date(),
      });
    } catch (error) {
      logger.warn("Support ticket alert email failed", { error, ticketId: ticket.id, userId: input.userId });
    }
  }

  return { ticket, message };
}

export async function getTicketForUser(userId: string, ticketId: string): Promise<TicketRow | null> {
  const [ticket] = await db
    .select()
    .from(supportTickets)
    .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, userId)))
    .limit(1);
  return ticket ?? null;
}

export async function getTicket(ticketId: string): Promise<TicketRow | null> {
  const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
  return ticket ?? null;
}

export async function getThread(ticketId: string): Promise<TicketMessageRow[]> {
  return db
    .select()
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, ticketId))
    .orderBy(supportMessages.createdAt);
}

export async function listTicketsForUser(userId: string, limit = 20): Promise<TicketRow[]> {
  return db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.userId, userId))
    .orderBy(desc(supportTickets.lastActivityAt))
    .limit(limit);
}

export class TicketClosedError extends Error {
  constructor() { super("This conversation is closed."); this.name = "TicketClosedError"; }
}

export async function addCustomerMessage(input: {
  ticket: TicketRow;
  userId: string;
  body: string;
}): Promise<TicketMessageRow> {
  const body = input.body.trim();
  const message = await db.transaction(async (tx) => {
    const [updated] = await tx.update(supportTickets).set({
      status: input.ticket.channel === "order" ? "escalated" : "open",
      lastActivityAt: new Date(), closedAt: null, resolvedAt: null, handledBy: null,
    }).where(and(eq(supportTickets.id, input.ticket.id), eq(supportTickets.userId, input.userId), ne(supportTickets.status, "closed")))
      .returning({ id: supportTickets.id });
    if (!updated) throw new TicketClosedError();
    const [created] = await tx.insert(supportMessages)
      .values({ ticketId: input.ticket.id, authorRole: "customer", authorUserId: input.userId, body }).returning();
    return created;
  });

  // Only notify admins of customer messages when the conversation is already in a human queue or escalated.
  // For standard AI conversations, the AI assistant handles the reply and will notify admins if escalation is needed.
  const isHumanHandled = input.ticket.status === "escalated" || input.ticket.channel === "order" || Boolean(input.ticket.assignedAdminId) || input.ticket.handledBy === "admin";
  if (isHumanHandled) {
    try {
      const [customer] = await db
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);
      if (customer) {
        await notifyAdminsOfNewMessage({
          messageId: message.id,
          ticketId: input.ticket.id,
          ticketSubject: input.ticket.subject,
          customerName: customer.name ?? "Customer",
          customerEmail: customer.email,
        });
      }
    } catch (error) {
      logger.error("Failed to notify admins of customer message", { error, ticketId: input.ticket.id });
    }
  }

  return message;
}

export async function notifyAdminsOfEscalatedTicket(ticketId: string, latestMessage?: string): Promise<void> {
  try {
    const ticket = await getTicket(ticketId);
    if (!ticket) return;

    const [customer] = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, ticket.userId))
      .limit(1);

    const userName = customer?.name ?? "Customer";
    const userEmail = customer?.email ?? "unknown@example.com";

    let preview = latestMessage;
    if (!preview) {
      const messages = await getThread(ticketId);
      const lastCustMsg = messages.filter((m) => m.authorRole === "customer").pop();
      preview = lastCustMsg?.body ?? ticket.subject;
    }

    await Promise.allSettled([
      sendSupportAlertForTicket({
        ticketId: ticket.id,
        subject: ticket.subject,
        userName,
        userEmail,
        message: preview,
        createdAt: new Date(),
      }),
      notifyAdminsOfNewMessage({
        ticketId: ticket.id,
        ticketSubject: ticket.subject,
        customerName: userName,
        customerEmail: userEmail,
      }),
    ]);
  } catch (error) {
    logger.warn("Failed to notify admins of escalated ticket", { error, ticketId });
  }
}

export async function addAssistantMessage(input: {
  ticketId: string;
  body: string;
  trace: string;
  status: SupportStatus;
  priority: SupportPriority;
  category: SupportCategory;
  confidence: number;
  escalated: boolean;
  resolved: boolean;
}): Promise<TicketMessageRow> {
  const now = new Date();
  const message = await db.transaction(async (tx) => {
    const [updated] = await tx.update(supportTickets).set({
      status: input.status, priority: input.priority, category: input.category,
      assistantConfidence: Math.round(input.confidence * 100), lastActivityAt: now,
      escalatedAt: input.escalated ? now : null, resolvedAt: input.resolved ? now : null,
      handledBy: input.resolved ? "assistant" : null,
    }).where(and(eq(supportTickets.id, input.ticketId), ne(supportTickets.status, "closed")))
      .returning({ id: supportTickets.id });
    if (!updated) throw new TicketClosedError();
    const [created] = await tx.insert(supportMessages)
      .values({ ticketId: input.ticketId, authorRole: "assistant", body: input.body, trace: input.trace }).returning();
    return created;
  });

  if (input.escalated || input.status === "escalated") {
    try {
      await notifyAdminsOfEscalatedTicket(input.ticketId, input.body);
    } catch (err) {
      logger.error("Failed to notify admins on assistant escalation", { error: err, ticketId: input.ticketId });
    }
  }

  if (input.resolved || input.status === "resolved") {
    try {
      await sendTicketTranscript(input.ticketId);
    } catch (err) {
      logger.error("Failed to send auto-transcript on assistant resolution", { error: err, ticketId: input.ticketId });
    }
  }

  return message;
}

export async function addAdminMessage(input: {
  ticket: TicketRow;
  adminId: string;
  body: string;
  status: SupportStatus;
  priority?: SupportPriority;
}): Promise<TicketMessageRow> {
  const now = new Date();
  const message = await db.transaction(async (tx) => {
    const [updated] = await tx.update(supportTickets).set({
      status: input.status,
      ...(input.priority ? { priority: input.priority } : {}),
      lastActivityAt: now,
      handledBy: input.status === "resolved" || input.status === "closed" ? "admin" : null,
      resolvedAt: input.status === "resolved" ? now : null,
      closedAt: input.status === "closed" ? now : null,
      assignedAdminId: input.ticket.assignedAdminId ?? input.adminId,
    }).where(eq(supportTickets.id, input.ticket.id)).returning({ id: supportTickets.id });
    if (!updated) throw new Error("Ticket not found");
    const [created] = await tx.insert(supportMessages)
      .values({ ticketId: input.ticket.id, authorRole: "admin", authorUserId: input.adminId, body: input.body }).returning();
    return created;
  });

  // Notify the ticket owner that an admin replied.
  try {
    const [owner] = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.id, input.ticket.userId))
      .limit(1);
    if (owner) {
      await notifyUserOfChatReply({
        messageId: message.id,
        userId: owner.id,
        ticketId: input.ticket.id,
        ticketSubject: input.ticket.subject,
        actorName: "Support team",
        actorRole: "admin",
      });
    }
  } catch (error) {
    logger.error("Failed to notify user of admin reply", { error, ticketId: input.ticket.id });
  }

  if (input.status === "resolved") {
    try {
      await sendTicketTranscript(input.ticket.id);
    } catch (err) {
      logger.error("Failed to send auto-transcript on admin resolution", { error: err, ticketId: input.ticket.id });
    }
  }

  return message;
}

export async function setTicketState(input: {
  ticketId: string;
  status?: SupportStatus;
  priority?: SupportPriority;
  adminId?: string;
}): Promise<void> {
  const now = new Date();
  const patch: Record<string, unknown> = { lastActivityAt: now };
  if (input.status) {
    patch.status = input.status;
    patch.resolvedAt = input.status === "resolved" ? now : null;
    patch.closedAt = input.status === "closed" ? now : null;
    if (input.adminId) patch.handledBy = input.status === "resolved" || input.status === "closed" ? "admin" : null;
  }
  if (input.priority) patch.priority = input.priority;
  await db.update(supportTickets).set(patch).where(eq(supportTickets.id, input.ticketId));

  if (input.status === "resolved") {
    try {
      await sendTicketTranscript(input.ticketId);
    } catch (err) {
      logger.error("Failed to send auto-transcript on status change to resolved", { error: err, ticketId: input.ticketId });
    }
  }
}

export async function escalateTicket(ticketId: string): Promise<void> {
  await db
    .update(supportTickets)
    .set({ status: "escalated", escalatedAt: new Date(), lastActivityAt: new Date(), handledBy: null })
    .where(and(eq(supportTickets.id, ticketId), ne(supportTickets.status, "closed")));

  try {
    await notifyAdminsOfEscalatedTicket(ticketId);
  } catch (err) {
    logger.error("Failed to notify admins on ticket escalation", { error: err, ticketId });
  }
}

/**
 * Deliver a full conversation transcript and satisfaction rating survey to the customer's email.
 */
export async function sendTicketTranscript(ticketId: string, _options?: { force?: boolean }): Promise<boolean> {
  try {
    const ticket = await getTicket(ticketId);
    if (!ticket) return false;

    const [customer] = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, ticket.userId))
      .limit(1);

    if (!customer?.email) {
      logger.warn("Cannot send transcript: customer has no email", { ticketId, userId: ticket.userId });
      return false;
    }

    const messages = await getThread(ticketId);
    if (messages.length === 0) return false;

    const transcriptMessages = messages.map((m) => ({
      role: m.authorRole as "customer" | "assistant" | "admin" | "system",
      body: m.body,
      createdAt: m.createdAt,
    }));

    const result = await sendSupportTranscriptEmail({
      ticketId: ticket.id,
      ticketSubject: ticket.subject,
      userName: customer.name ?? "Customer",
      userEmail: customer.email,
      status: ticket.status,
      resolvedAt: ticket.resolvedAt ?? undefined,
      currentRating: ticket.rating ?? undefined,
      messages: transcriptMessages,
    });

    if (result.success) {
      await db
        .update(supportTickets)
        .set({ transcriptSentAt: new Date() })
        .where(eq(supportTickets.id, ticket.id));
      return true;
    }
    return false;
  } catch (error) {
    logger.error("Failed to send support ticket transcript email", { error, ticketId });
    return false;
  }
}

/**
 * Record a 1-5 star satisfaction rating and optional feedback note for a support ticket.
 */
export async function rateTicket(input: {
  ticketId: string;
  userId?: string;
  rating: number;
  feedback?: string;
  reopen?: boolean;
}): Promise<TicketRow | null> {
  const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
  const feedback = input.feedback?.trim() ? input.feedback.trim().slice(0, 2000) : null;
  const isLowRating = rating <= 2;

  const whereClause = input.userId
    ? and(eq(supportTickets.id, input.ticketId), eq(supportTickets.userId, input.userId))
    : eq(supportTickets.id, input.ticketId);

  const [ticket] = await db.select().from(supportTickets).where(whereClause).limit(1);
  if (!ticket) return null;

  const patch: Record<string, unknown> = {
    rating,
    feedback,
    lastActivityAt: new Date(),
  };

  // If customer asked to reopen or rated low (1-2 stars), elevate priority for review
  if (input.reopen || (isLowRating && ticket.status === "resolved")) {
    patch.priority = "urgent";
    if (input.reopen) {
      patch.status = "escalated";
      patch.escalatedAt = new Date();
      patch.resolvedAt = null;
      patch.handledBy = null;
    }
  }

  const [updated] = await db
    .update(supportTickets)
    .set(patch)
    .where(whereClause)
    .returning();

  if (updated && (input.reopen || (isLowRating && feedback))) {
    try {
      await db.insert(supportMessages).values({
        ticketId: updated.id,
        authorRole: "system",
        body: input.reopen
          ? `Customer reopened this conversation with a ${rating}-star review${feedback ? `: "${feedback}"` : ""}. Escalated to senior support.`
          : `Customer recorded a ${rating}-star satisfaction review${feedback ? `: "${feedback}"` : ""}. Flagged for quality review.`,
      });
    } catch (err) {
      logger.warn("Could not record system review message", { error: err, ticketId: updated.id });
    }
  }

  return updated ?? null;
}

/** Queue counters for the admin rail. Open means nobody is looking yet. */
export async function ticketQueueSummary(): Promise<{
  open: number;
  escalated: number;
  waiting: number;
  resolvedToday: number;
  csatAverage: number;
  csatCount: number;
  lowRatingCount: number;
}> {
  const [openRow] = await db.select({ total: count() }).from(supportTickets).where(eq(supportTickets.status, "open"));
  const [escalatedRow] = await db.select({ total: count() }).from(supportTickets).where(eq(supportTickets.status, "escalated"));
  const [waitingRow] = await db.select({ total: count() }).from(supportTickets).where(eq(supportTickets.status, "waiting_on_customer"));
  const [resolvedRow] = await db
    .select({ total: count() })
    .from(supportTickets)
    .where(and(eq(supportTickets.status, "resolved"), sql`${supportTickets.resolvedAt} > now() - interval '1 day'`));

  const [csatRow] = await db
    .select({
      avgRating: sql<string>`coalesce(round(avg(${supportTickets.rating})::numeric, 1), 0)`,
      totalRated: sql<string>`count(${supportTickets.rating})`,
      lowRatings: sql<string>`count(*) filter (where ${supportTickets.rating} <= 2)`,
    })
    .from(supportTickets)
    .where(sql`${supportTickets.rating} is not null`);

  return {
    open: Number(openRow?.total ?? 0),
    escalated: Number(escalatedRow?.total ?? 0),
    waiting: Number(waitingRow?.total ?? 0),
    resolvedToday: Number(resolvedRow?.total ?? 0),
    csatAverage: Number(csatRow?.avgRating ?? 0),
    csatCount: Number(csatRow?.totalRated ?? 0),
    lowRatingCount: Number(csatRow?.lowRatings ?? 0),
  };
}
