import { releaseRefundedOrderHolds } from "@/lib/payments/refunded-hold-recovery";
import { isVercelPreview } from "@/lib/platform/financial-environment";
import { timingSafeEqual } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { lagosDay, runDailyReconciliation } from "@/lib/payments/daily-reconciliation";
import { processAutoRefunds } from "@/lib/services/auto-refund";
import { expiredHolds } from "@/lib/payments/reservations";
import { sweepPendingNumberCodes } from "@/lib/services/numbers/number-code-sync";
import { dispatchWalletEmails, walletEmailConfigured } from "@/lib/email/wallet-email-outbox";
import { sweepTopupOrders } from "@/lib/services/foxreload/topup-orders";
import { sweepEsimOrders } from "@/lib/services/foxreload/esim-orders";
import { sweepCodeOrders } from "@/lib/services/foxreload/code-orders";
import { sweepTelegramStars, pruneTelegramQuotes } from "@/lib/services/foxreload/stars-orders";
import { sweepBoostDeliveries } from "@/lib/services/boosts/boost-status";
import { expireFinishedRentals } from "@/lib/services/rental-expiry";
import { runScheduledOrders } from "@/lib/services/scheduled-orders";
import { sweepPendingEsimOrders } from "@/lib/services/esim/esim-fulfilment";
import { settleReferralRewards } from "@/lib/content/referrals";
import { purgeExpiredClosedAccounts } from "@/lib/identity/retention";
import { reconcileInFlightPayouts } from "@/lib/payments/payouts";
import { pruneWebhookEvents } from "@/lib/payments/webhook-events";
import { backfillOnboardingEmails } from "@/lib/email/onboarding-emails";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";
import { logger } from "@/lib/platform/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The one scheduled job.
 *
 * Vercel's Hobby plan allows two cron entries; this app needs three tasks. One
 * entry calling all three is not a workaround — it is the better arrangement,
 * because the order is a dependency, not a coincidence:
 *
 *   1. **close yesterday's books** first, before today's auto-refunds write new
 *      ledger rows that would make the close read a moving target;
 *   2. **drain the wallet email outbox**, so the receipts for yesterday go out;
 *   3. **read every open boost back**, because a delivery state that only updates
 *      when the customer opens the page is not supervision — a boost the panel
 *      cancelled on Tuesday would read `active` on Friday for anyone who never
 *      looked, and never reach a human;
 *   4. **finish number orders nobody is watching** -- a code only ever arrived
 *      while the order page was open, so this asks the suppliers directly. It
 *      has to run *before* the refund sweep: a code that landed a minute ago is
 *      a delivery, not a refund plus a number we paid for and never used;
 *   5. **sweep auto-refunds**, which is the only step that writes money;
 *   5. **close finished rentals** last, so a rental whose term ended stops reading
 *      as live even if its owner never opens the page. It runs after the refund
 *      sweep on purpose: a single-use number whose window closed unfulfilled must
 *      reach the refund step while it still says `active`;
 *   6. **run the schedules that are due**, after the refund sweep so an order it
 *      creates is never examined by the sweep in the same run. Recurring orders
 *      exist as an API and a processor but no job ever called them, which made a
 *      stored schedule a promise nothing kept; this is the caller;
 *   7. **ask about payouts the provider has not reported**, because a customer's
 *      money must not depend on a webhook arriving.
 *
 * Each step is isolated: a failure in one is reported and the next still runs,
 * because an email outage must never stop a refund sweep. The old per-task
 * endpoints stay deployed for a manual run (`/api/cron/auto-refund`,
 * `/api/cron/wallet-emails`) — they are simply no longer scheduled.
 */

function authorized(value: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !value) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(value);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

type Step = { ok: boolean; detail: string };

async function runStep(name: string, step: () => Promise<Step>): Promise<Step> {
  try {
    return await step();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logger.error(`Nightly step failed: ${name}`, { step: name, detail });
    return { ok: false, detail };
  }
}

async function handler(request: NextRequest) {
  if (!authorized(request.headers.get("authorization"))) {
    logger.warn("Unauthorized nightly cron attempt");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (isVercelPreview()) return NextResponse.json({ error: "Scheduled jobs are unavailable in preview" }, { status: 503 });

  const day = request.nextUrl.searchParams.get("day") ?? lagosDayBack();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return NextResponse.json({ error: "day must be YYYY-MM-DD" }, { status: 400 });
  }

  const close = await runStep("daily-reconciliation", async () => {
    const result = await runDailyReconciliation(day);
    return {
      ok: result.status === "clean",
      detail: `${result.day}: ${result.status}, ${result.discrepancies} discrepanc(ies), ${result.accountsChecked} accounts`,
    };
  });

  const emails = await runStep("wallet-emails", async () => {
    if (isPreviewDatabase() || !walletEmailConfigured()) {
      return { ok: true, detail: "skipped: email worker not configured" };
    }
    try {
      const { queueExpiryReminders } = await import("@/lib/email/expiry-reminders");
      await queueExpiryReminders();
    } catch { logger.error("Expiry reminder scheduling failed"); }
    const counts = await dispatchWalletEmails();
    // `retry` and `review` are not failures of the run: the outbox owns them,
    // with its own lease and retry budget.
    return { ok: true, detail: `sent ${counts.sent}, retry ${counts.retry}, review ${counts.review}` };
  });

  /*
   * Finish the onboarding sequence for accounts that verified but never got the
   * receipt or the welcome. Everyone who confirmed an address before those two
   * emails existed is in that state, and re-verifying is impossible -- the token
   * is spent. Bounded to recent signups, because a "welcome aboard" months late
   * reads as phishing.
   */
  const onboarding = await runStep("onboarding-emails", async () => {
    if (isPreviewDatabase() || !walletEmailConfigured()) {
      return { ok: true, detail: "skipped: email worker not configured" };
    }
    const counts = await backfillOnboardingEmails({ limit: 25, sinceDays: 30 });
    return { ok: true, detail: `backfilled ${counts.sent} of ${counts.considered} recent account(s)` };
  });

  const boosts = await runStep("boost-status", async () => {
    const result = await sweepBoostDeliveries();
    if (result.skipped) return { ok: true, detail: `skipped: ${result.skipped}` };
    return {
      ok: true,
      detail: `checked ${result.checked}, changed ${result.changed}, delivered ${result.delivered}, review ${result.review}, quiet ${result.quiet}, unanswered ${result.unanswered}`,
    };
  });

  // Codes only reached the order page, and only while it was open. This asks the
  // suppliers for the orders nobody is watching, and it runs *before* the refund
  // sweep on purpose: a code that arrived a minute ago must be delivered, not
  // refunded alongside the cost we already paid for the number.
  const numberCodes = await runStep("number-codes", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    const result = await sweepPendingNumberCodes();
    return {
      ok: true,
      detail: `checked ${result.checked}, delivered ${result.delivered}, pending ${result.pending}, failed ${result.failed}`,
    };
  });

  const stars = await runStep("telegram-stars", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    const checked = await sweepTelegramStars();
    const pruned = await pruneTelegramQuotes();
    return { ok: true, detail: `checked ${checked}, pruned ${pruned} expired quote(s)` };
  });

  const codes = await runStep("digital-codes", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    const checked = await sweepCodeOrders();
    return { ok: true, detail: `checked ${checked}` };
  });

  const foxEsims = await runStep("digital-esims", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    return { ok: true, detail: `checked ${await sweepEsimOrders()}` };
  });

  const topups = await runStep("direct-topups", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    const checked = await sweepTopupOrders();
    return { ok: true, detail: `checked ${checked}` };
  });

  const refunds = await runStep("auto-refund", async () => {
    const { refunded, cancelled } = await processAutoRefunds();
    return { ok: true, detail: `refunded ${refunded}, released ${cancelled}` };
  });

  // Wallet holds that outlived their window. This *reports* and nothing more:
  // releasing them would refund an order the supplier may have accepted, and
  // settling them would charge for one nobody confirmed. Naming them is what
  // turns "a customer's money is stuck" into a fixable queue item.
  const holds = await runStep("wallet-holds", async () => {
    const released = await releaseRefundedOrderHolds();
    const stale = await expiredHolds(25);
    if (stale.length === 0) return { ok: true, detail: `released ${released} already-refunded hold(s); no open holds past their window` };
    for (const hold of stale) {
      logger.error("Wallet hold past its window needs a decision", {
        reservationId: hold.id,
        service: hold.service,
        amount: hold.amount,
        status: hold.status,
        orderId: hold.orderId,
      });
    }
    return { ok: false, detail: `released ${released} already-refunded hold(s); ${stale.length} open hold(s) need review` };
  });

  // An eSIM bought while the supplier was still provisioning is recorded
  // uncharged until its profile can be read. This sweep finishes those, and
  // charges only what it can actually hand over.
  const esim = await runStep("esim-orders", async () => {
    const result = await sweepPendingEsimOrders();
    return { ok: true, detail: `completed ${result.completed}, pending ${result.pending}, failed ${result.failed}` };
  });

  // Recurring orders: the processor buys first and charges only what it bought,
  // so a skipped run costs nothing and stays due for the next night.
  const scheduled = await runStep("scheduled-orders", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    const counts = await runScheduledOrders();
    return {
      ok: true,
      detail: `processed ${counts.processed}, skipped ${counts.skipped}, failed ${counts.failed}, deferred ${counts.deferred}`,
    };
  });

  const rentals = await runStep("rental-expiry", async () => {
    const result = await expireFinishedRentals();
    const { remindExpiringRentals } = await import("@/lib/notifications/rental-reminders");
    await remindExpiringRentals();
    return { ok: true, detail: `expired ${result.expired}` };
  });

  // An invitation pays out when the invited account has a delivered order, and
  // that can happen days after the invite (a hand-sourced account order is
  // fulfilled by a person). The purchase path settles the common case
  // immediately; this is the sweep that catches the rest, and it is idempotent.
  const referrals = await runStep("referrals", async () => {
    const result = await settleReferralRewards();
    return {
      ok: true,
      detail: `credited ${result.credited}, pending ${result.pending}, skipped ${result.skipped}, voided ${result.voided}`,
    };
  });

  // Payouts are sent on request now, and the fast path is the provider's signed
  // event. This is the one that does not depend on a message arriving: it asks
  // Paystack about anything still in flight after ten minutes, and applies the
  // answer through the same guarded path a webhook uses. Without it a payout the
  // provider settled and never reported would read "sent" forever.
  const payouts = await runStep("payouts", async () => {
    if (isPreviewDatabase()) return { ok: true, detail: "skipped: preview database" };
    const result = await reconcileInFlightPayouts();
    return {
      ok: true,
      detail: `checked ${result.checked}, settled ${result.settled}, refunded ${result.refunded}, still pending ${result.stillPending}, unreadable ${result.failed}`,
    };
  });

  // The delivery log is a receipt, not a ledger: keeping 30 days is enough to
  // answer "is the webhook arriving?" and short enough that a flood of forged
  // requests cannot grow the table without bound.
  const webhookLog = await runStep("webhook-log", async () => {
    const pruned = await pruneWebhookEvents(30);
    return { ok: true, detail: `pruned ${pruned} delivery record(s) older than 30 days` };
  });

  // The retention horizon, last and off by default. With
  // `RETENTION_PURGE_ENABLED` unset this only counts what is due, which is the
  // point: the number is visible for as long as it takes to decide that deleting
  // financial records is what should happen next.
  const retention = await runStep("retention", async () => {
    const sweep = await purgeExpiredClosedAccounts();
    return {
      ok: true,
      detail: sweep.armed
        ? `armed: due ${sweep.due}, purged ${sweep.purged}, held ${sweep.held}`
        : `not armed: due ${sweep.due} (set RETENTION_PURGE_ENABLED=true to remove them)`,
    };
  });

  let mobile: Step = { ok: true, detail: "skipped: mobile recovery disabled or historical run" };
  if (process.env.CLUBKONNECT_RECOVERY_ENABLED === "true" && !request.nextUrl.searchParams.has("day") && !isPreviewDatabase()) {
    try { mobile = await (await import("@/lib/services/data/mobile-recovery")).sweepMobileOrders(); }
    catch { mobile = { ok: false, detail: "mobile recovery unavailable" }; }
  }
  const allOk = mobile.ok && close.ok && emails.ok && onboarding.ok && boosts.ok && numberCodes.ok && stars.ok && codes.ok && foxEsims.ok && topups.ok && refunds.ok && holds.ok && esim.ok && scheduled.ok && rentals.ok && referrals.ok && payouts.ok && webhookLog.ok && retention.ok;
  // Do not spend reconciliation time on monitoring. Skip historical reruns.
  if (!request.nextUrl.searchParams.has("day") && !isPreviewDatabase()) {
    after(async () => {
      try {
        const status = await (await import("@/lib/admin/reconciliation-alerts")).notifyReconciliation();
        if (status === "unconfigured" || status === "rejected") logger.warn("Reconciliation alert unavailable", { status });
        else logger.info("Reconciliation alert check", { status });
      } catch { logger.warn("Reconciliation alert check failed"); }
    });
    after(async () => {
      try { await (await import("@/lib/admin/feed-warnings")).checkFunding(); }
      catch { logger.warn("Nightly funding check unavailable"); }
    });
  }
  logger.info("Nightly run finished", {
    day,
    allOk,
    mobile: mobile.detail,
    close: close.detail,
    emails: emails.detail,
    onboarding: onboarding.detail,
    boosts: boosts.detail,
    numberCodes: numberCodes.detail,
    stars: stars.detail,
    codes: codes.detail,
    foxEsims: foxEsims.detail,
    topups: topups.detail,
    refunds: refunds.detail,
    holds: holds.detail,
    esim: esim.detail,
    scheduled: scheduled.detail,
    rentals: rentals.detail,
    referrals: referrals.detail,
    retention: retention.detail,
  });

  return NextResponse.json(
    { ok: allOk, day, steps: { mobile, close, emails, onboarding, boosts, numberCodes, stars, codes, foxEsims, topups, refunds, holds, esim, scheduled, rentals, referrals, retention } },
    { status: allOk ? 200 : 207, headers: { "Cache-Control": "no-store" } },
  );
}

/** Yesterday in Lagos (UTC+1, no daylight saving), which is the day being closed. */
function lagosDayBack(): string {
  return lagosDay(new Date(Date.now() - 24 * 60 * 60 * 1000));
}

export const GET = handler;
export const POST = handler;
