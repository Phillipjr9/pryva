import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { disposableInboxes, inboxMessages, users } from "@/db/schema";
import {
  cancelFleexaEmail,
  checkFleexaEmail,
  FleexaError,
  type FleexaEmailMessage,
} from "@/lib/providers/fleexa";
import {
  cancelTempMail,
  checkTempMail,
  createTempMailInbox,
  isTempMailConfigured,
  TempMailError,
  type TempMailMessage,
} from "@/lib/providers/tempmail";
import { logger } from "@/lib/platform/logger";

/** Public inboxes are free; new supplier-funded inbox creation is paused until
 * it can reserve a durable claim before any purchase. Existing inboxes remain readable. */

export const INBOX_PROVIDER = "fleexa";
/** An inbox source, never an order provider, so it stays out of ORDER_PROVIDERS. */
const TEMPMAIL_INBOX_PROVIDER = "tempmail";

/**
 * Which provider to use for disposable inboxes.
 *
 * - "fleexa": Wholesale Nigerian B2B email provider (requires FLEEXA_API_KEY and NGN balance).
 * - "tempmail": Zero-setup public disposable email provider (requires no custom domain or keys).
 */
export function getInboxProvider(): "fleexa" | "tempmail" {
  const env = process.env.INBOX_PROVIDER?.trim().toLowerCase();
  if (env === "fleexa") return "fleexa";
  // A shared SMS credential is not authorization to buy inboxes.
  return TEMPMAIL_INBOX_PROVIDER;
}

/** Whether the active inbox provider is configured and available. */
export function isInboxConfigured(): boolean {
  const provider = getInboxProvider();
  if (provider === "fleexa") {
    // Buying before a durable claim can spend repeatedly on retries or races.
    return false;
  }
  return isTempMailConfigured();
}

/** One free inbox per account per day. The database enforces it; this documents it. */
export const FREE_INBOXES_PER_DAY = 1;

export type InboxErrorCode =
  | "NOT_CONFIGURED"
  | "DAILY_LIMIT"
  | "ALREADY_ACTIVE"
  | "NOT_FOUND"
  | "PROVIDER_FAILED"
  | "RECONCILE_FAILED";

export class InboxError extends Error {
  constructor(
    readonly code: InboxErrorCode,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "InboxError";
  }
}

/**
 * The daily key the unique index counts on.
 *
 * UTC rather than the server's or the customer's local date, so the day a cap
 * resets does not depend on where a request happened to be served from — and so
 * two instances cannot disagree about which day it is and let a customer take two
 * inboxes.
 */
export function dailyKeyFor(userId: string, now: Date = new Date()): string {
  return `${userId}:${now.toISOString().slice(0, 10)}`;
}

/**
 * A hash of the parts of a message that distinguish it from its neighbours.
 *
 * The supplier gives its messages no identity of their own and polling re-reads
 * the entire mailbox, so without a stable fingerprint every refresh would insert
 * the mailbox again. The body is truncated before hashing: it can be large, and
 * only enough of it is needed to tell two messages with the same subject and
 * sender apart.
 */
export function messageFingerprint(message: FleexaEmailMessage): string {
  const material = [
    message.subject ?? "",
    message.from ?? "",
    message.receivedAt ?? "",
    (message.body ?? "").slice(0, 512),
  ].join("\u0000");
  return createHash("sha256").update(material).digest("hex");
}

function parseExpiry(value: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Which unique index refused the insert, so the customer gets the true reason. */
function classifyUniqueViolation(error: unknown): InboxErrorCode | null {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("disposable_inboxes_free_daily_key")) return "DAILY_LIMIT";
  if (message.includes("disposable_inboxes_one_active_free_per_user")) return "ALREADY_ACTIVE";
  return null;
}

export type CreatedInbox = {
  id: string;
  address: string;
  domain: string | null;
  tier: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
};

/**
 * Whether a failed create might already have bought something.
 *
 * The distinction decides two things: whether the customer's daily attempt is
 * given back, and whether we say "try again" or "we are checking". A refusal from
 * the feed (an error envelope, a 4xx, a missing price) means nothing was bought. A
 * timeout, an unreachable host or an incomplete receipt means the opposite may be
 * true, and guessing in the customer's favour there would spend real money on
 * every retry.
 */
export function mayHaveSpentMoney(error: unknown): boolean {
  if (error instanceof InboxError) return error.code === "RECONCILE_FAILED";
  if (error instanceof FleexaError) {
    return ["INCOMPLETE_RECEIPT", "UPSTREAM_UNREACHABLE"].includes(error.code ?? "");
  }
  if (error instanceof TempMailError) return false;
  return true;
}

export async function createFreeInbox(userId: string): Promise<CreatedInbox> {
  if (getInboxProvider() === "fleexa") {
    throw new InboxError("NOT_CONFIGURED", 503, "New supplier-funded inboxes are temporarily unavailable. Existing inboxes remain accessible.");
  }
  const created = await createTempMailInbox();
  try {
    const row = await db.transaction(async (tx) => {
      // One active inbox per user; rollback the old state if the insert fails.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
      await tx.update(disposableInboxes).set({ status: "saved" })
        .where(and(eq(disposableInboxes.userId, userId), eq(disposableInboxes.status, "active")));
      const [inserted] = await tx.insert(disposableInboxes).values({
        userId, provider: TEMPMAIL_INBOX_PROVIDER, providerInboxId: created.id, address: created.address,
        domain: created.domain, tier: "free", status: "active", dailyKey: null,
        expiresAt: parseExpiry(created.expiresAt),
      }).returning();
      if (!inserted) throw new Error("Inbox could not be recorded");
      return inserted;
    });
    return {
      id: row.id, address: row.address, domain: row.domain, tier: row.tier, status: row.status,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null, createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    const code = classifyUniqueViolation(error);
    if (!code) throw error;
    await cancelTempMail(created.id, created.address).catch(() => undefined);
    throw new InboxError(code, 429, "You already have an active inbox. Refresh your inboxes before trying again.");
  }
}

export type InboxView = {
  id: string;
  address: string;
  tier: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
  discardedAt: string | null;
};

function viewOf(row: typeof disposableInboxes.$inferSelect): InboxView {
  return {
    id: row.id,
    address: row.address,
    tier: row.tier,
    status: row.status,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    discardedAt: row.discardedAt ? row.discardedAt.toISOString() : null,
  };
}

/** This customer's inboxes, newest first. Never another customer's. */
export async function listInboxes(userId: string, limit = 20): Promise<InboxView[]> {
  const rows = await db
    .select()
    .from(disposableInboxes)
    .where(eq(disposableInboxes.userId, userId))
    .orderBy(desc(disposableInboxes.createdAt))
    .limit(limit);
  return rows.map(viewOf);
}

async function ownInbox(userId: string, inboxId: string) {
  const [row] = await db
    .select()
    .from(disposableInboxes)
    // Ownership is part of the lookup rather than a check afterwards, so there is
    // no path that reads somebody else's inbox and then decides not to return it.
    .where(and(eq(disposableInboxes.id, inboxId), eq(disposableInboxes.userId, userId)))
    .limit(1);
  if (!row) throw new InboxError("NOT_FOUND", 404, "That inbox does not exist.");
  return row;
}

export type InboxMessageView = {
  subject: string | null;
  from: string | null;
  body: string | null;
  code: string | null;
  receivedAt: string | null;
};

export type PollResult = {
  inbox: InboxView;
  messages: InboxMessageView[];
  code: string | null;
  /** Whether the messages came from storage rather than a live provider read. */
  stored: boolean;
  /** A refresh warning when stored messages are shown after a provider outage. */
  warning?: string;
};

/** Read an owned inbox. Public-provider messages and paid messages are retained;
 * other free supplier messages are read live. */
export async function pollInbox(userId: string, inboxId: string): Promise<PollResult> {
  const row = await ownInbox(userId, inboxId);
  if (row.status !== "active" || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) {
    // A discarded or expired inbox can still have retained messages worth
    // showing, but there is nothing left to poll at the provider.
    const stored = await storedMessages(row.id);
    return { inbox: viewOf(row.status === "active" ? { ...row, status: "expired" } : row), messages: stored, code: stored.find((m) => m.code)?.code ?? null, stored: true };
  }

  let checked: { messages: (FleexaEmailMessage | TempMailMessage)[]; code: string | null };
  try {
    checked =
      row.provider === TEMPMAIL_INBOX_PROVIDER
        ? await checkTempMail(row.providerInboxId, row.address)
        : await checkFleexaEmail(row.providerInboxId);
  } catch (error) {
    logger.warn("Inbox polling failed at provider", {
      inboxId: row.id,
      provider: row.provider,
      reason: error instanceof Error ? error.message : String(error),
    });
    const stored = await storedMessages(row.id);
    if (stored.length > 0) {
      return {
        inbox: viewOf(row),
        messages: stored,
        code: stored.find((m) => m.code)?.code ?? null,
        stored: true,
        warning: "Could not refresh this inbox. Showing messages already received.",
      };
    }
    throw new InboxError("PROVIDER_FAILED", 502, "Could not check this inbox right now. Try again shortly.");
  }

  if (row.tier === "paid" || row.provider === TEMPMAIL_INBOX_PROVIDER) {
    if (checked.messages.length > 0) {
      await db
        .insert(inboxMessages)
        .values(
          checked.messages.map((message) => ({
            inboxId: row.id,
            userId,
            fingerprint: messageFingerprint(message),
            subject: message.subject,
            fromAddress: message.from,
            body: message.body,
            code: message.code,
            receivedAt: parseExpiry(message.receivedAt),
          })),
        )
        // The whole point: a repeated poll inserts nothing new.
        .onConflictDoNothing();
    }
    const stored = await storedMessages(row.id);
    return { inbox: viewOf(row), messages: stored, code: checked.code ?? stored.find((m) => m.code)?.code ?? null, stored: true };
  }

  const messages: InboxMessageView[] = checked.messages.map((message) => ({
    subject: message.subject,
    from: message.from,
    body: message.body,
    code: message.code,
    receivedAt: message.receivedAt,
  }));
  return { inbox: viewOf(row), messages, code: checked.code ?? messages.find((m) => m.code)?.code ?? null, stored: false };
}

async function storedMessages(inboxId: string): Promise<InboxMessageView[]> {
  const rows = await db
    .select()
    .from(inboxMessages)
    .where(eq(inboxMessages.inboxId, inboxId))
    .orderBy(desc(inboxMessages.receivedAt));
  return rows.map((row) => ({
    subject: row.subject,
    from: row.fromAddress,
    body: row.body,
    code: row.code,
    receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
  }));
}

/** Select a saved, unexpired inbox without reviving a discarded mailbox. */
export async function activateInbox(userId: string, inboxId: string): Promise<InboxView> {
  const row = await ownInbox(userId, inboxId);

  if ((row.status !== "saved" && row.status !== "active") || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) {
    throw new InboxError("NOT_FOUND", 409, "This inbox is no longer available to activate.");
  }
  if (row.status === "active") return viewOf(row);

  const activated = await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    await tx.update(disposableInboxes).set({ status: "saved" })
      .where(and(eq(disposableInboxes.userId, userId), eq(disposableInboxes.status, "active")));
    const [selected] = await tx.update(disposableInboxes).set({ status: "active", discardedAt: null })
      .where(and(eq(disposableInboxes.id, row.id), eq(disposableInboxes.userId, userId), eq(disposableInboxes.status, "saved")))
      .returning();
    if (!selected || (selected.expiresAt && selected.expiresAt.getTime() <= Date.now())) {
      throw new InboxError("NOT_FOUND", 409, "This inbox is no longer available to activate.");
    }
    return selected;
  });

  return viewOf(activated);
}

export async function discardInbox(userId: string, inboxId: string): Promise<InboxView> {
  const row = await ownInbox(userId, inboxId);
  if (row.status === "discarded") return viewOf(row);

  try {
    if (row.provider === TEMPMAIL_INBOX_PROVIDER) {
      await cancelTempMail(row.providerInboxId, row.address);
    } else {
      await cancelFleexaEmail(row.providerInboxId);
    }
  } catch (cancelError) {
    logger.warn("Could not cancel inbox at provider during discard", {
      inboxId: row.id,
      provider: row.provider,
      reason: cancelError instanceof Error ? cancelError.message : String(cancelError),
    });
  }

  const [updated] = await db
    .update(disposableInboxes)
    .set({ status: "discarded", discardedAt: new Date() })
    .where(and(eq(disposableInboxes.id, row.id), eq(disposableInboxes.userId, userId)))
    .returning();

  if (!updated) throw new InboxError("RECONCILE_FAILED", 409, "That inbox changed while you were discarding it.");
  return viewOf(updated);
}
