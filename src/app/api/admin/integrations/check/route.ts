import { recordBalance, balanceFailure } from "@/lib/admin/feed-warnings";
import { authorizeAdminApi } from "@/lib/identity/admin-auth";
import { monitoredFeeds } from "@/lib/admin/supplier-monitor";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { createRateLimiter } from "@/lib/platform/rate-limit";

export const maxDuration = 60;
const limit = createRateLimiter({ windowMs: 30_000, maxRequests: 1 });
function reply(message: string, status = 200) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const access = await authorizeAdminApi(request);
  if (access.response) return access.response;
  if (financialActionsUnavailable()) return reply("Live checks disabled in this environment.", 503);
  const params = new URL(request.url).searchParams;
  const feed = monitoredFeeds().find(item => item.id === params.get("feed"));
  const action = params.get("action");
  const run = action === "otp6" && feed?.id === "rentals"
    ? async () => (await import("@/lib/providers/fleexa")).checkFleexaOtp6Nigeria()
    : action === "otp5" && feed?.id === "rentals"
    ? async () => (await import("@/lib/providers/fleexa")).checkFleexaOtp5()
    : action === "travel" && feed?.id === "rentals"
    ? async () => (await import("@/lib/providers/fleexa")).checkFleexaTravelEsim()
    : (action === "sms4" || action === "sms5") && feed?.id === "rentals"
    ? async () => (await import("@/lib/providers/fleexa")).checkRentalEngine(action)
    : action === "wallet" && feed?.id === "rentals"
    ? async () => (await import("@/lib/providers/fleexa")).checkFleexaWallet()
    : action === "us-whatsapp" && feed?.id === "otp"
    ? async () => (await import("@/lib/admin/otp-check")).checkUsWhatsappOtp()
    : action === "offers" && feed?.id === "otp"
    ? async () => (await import("@/lib/admin/otp-check")).checkNigeriaOtp()
    : action === "balance" ? feed?.balance : action === "refresh" ? feed?.refresh : null;
  if (!feed?.configured || !run) return reply("Check unavailable.", 400);
  const budget = await limit(`admin-feed:${feed.id}:${action}`);
  if (budget.unavailable || !budget.allowed) return reply("Please wait 30 seconds before checking again.", budget.unavailable ? 503 : 429);
  try {
    const result = await run();
    if (typeof result === "string") {
      if (action === "balance") await recordBalance(feed.id, result).catch(() => undefined);
      return reply(result);
    }
    if ("partial" in result && result.partial) return reply("Partial or stale listings. Recheck status shortly.");
    return reply("Catalogue read complete. Background refreshes may still be running.");
  } catch (error) {
    if (action === "balance") await recordBalance(feed.id, balanceFailure).catch(() => undefined);
    if (feed.id === "otp" && action === "balance" && error instanceof Error && "code" in error) {
      if (error.code === "NOT_FOUND") return reply("No wallet for this key. Use a Bitcall account key, not a tenant-owner key.", 404);
      if (error.code === "SERVICE_UNAVAILABLE") return reply("Ledger unavailable. Balance unknown; try again shortly.", 503);
    }
    if ((feed.id === "otp" || feed.id === "esim") && error instanceof Error && "code" in error && error.code === "INVALID_API_KEY") {
      return reply("Access rejected. Verify the live key pair, revocation status and IP restrictions.", 502);
    }
    return reply("Check failed. Verify supplier access and retry later.", 502);
  }
}
