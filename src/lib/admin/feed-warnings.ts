import "server-only";
import { db } from "@/db";
import { feedChecks } from "@/db/schema";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { createRateLimiter } from "@/lib/platform/rate-limit";
import { logger } from "@/lib/platform/logger";
import { monitoredFeeds } from "./supplier-monitor";

const daily = createRateLimiter({ windowMs: 20 * 60 * 60_000, maxRequests: 1 });
export const balanceFailure = "Balance check failed. Verify access and try again.";
export function balanceWarning(message: string) {
  return /^(Low balance|Account inactive|Balance unavailable|Currency unconfirmed|Balance check failed|USD funds: unknown)/.test(message);
}

// Account, Bitcall and Fleexa wallet figures are live only, including on reads of legacy checks.
function savedMessage(feed: string, message: string) {
  if (!["otp", "rentals", "accszone", "bulkacc"].includes(feed) || message === balanceFailure) return message;
  if (message.startsWith("Low balance")) return "Low balance at last check · Check live balance";
  return balanceWarning(message) ? "Balance unavailable" : "Check live balance for current funds";
}
export async function recordBalance(feed: string, message: string) {
  const warning = balanceWarning(message);
  if (warning) logger.warn("Integration needs attention", { feed, reason: message === balanceFailure ? "check_failed" : "funding" });
  const data = { message: savedMessage(feed, message), warning, checkedAt: new Date() };
  await db.insert(feedChecks).values({ feed, ...data }).onConflictDoUpdate({ target: feedChecks.feed, set: data });
}

export async function checkFunding() {
  if (!persistentDatabaseConfigured() || financialActionsUnavailable()) return;
  const budget = await daily("nightly:funding:v1");
  if (!budget.allowed || budget.unavailable) return;
  await Promise.all(monitoredFeeds().map(async feed => {
    if (!feed.configured || !feed.balance) return;
    const message = await feed.balance().catch(() => balanceFailure);
    await recordBalance(feed.id, message);
  }));
}

export async function savedChecks() {
  if (!persistentDatabaseConfigured()) return [];
  try { return (await db.select().from(feedChecks)).map(row => ({ ...row, message: savedMessage(row.feed, row.message) })); } catch { return []; }
}
