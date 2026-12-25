import { SINGLE_NUMBER_WINDOW } from "@/lib/services/refund-policy";
import { accountReadRateLimiter, rateLimitRefusal } from "@/lib/platform/rate-limit";
import { otpRoute } from "@/lib/services/numbers/otp-route";
import { salesPaused, pausedResponse, numberLane } from "@/lib/services/sales-controls";
import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, users, type Order } from "@/db/schema";
import { afterPurchase, beginPurchase } from "@/lib/checkout/purchase";
import { getCurrentUser } from "@/lib/identity/auth";
import { findPlan, type Plan } from "@/lib/services/catalog";
import { FleexaError } from "@/lib/providers/fleexa";
import { fulfilmentIntent, fulfillPlan, type FulfilledOrder } from "@/lib/services/fulfillment";
import {
  holdForReview,
  linkReservationToOrder,
  releaseReservation,
  reserveWallet,
  settleReservation,
} from "@/lib/payments/reservations";
import { makeReference } from "@/lib/payments/wallet";
import { findOtpCheckoutOffer } from "@/lib/services/numbers/otp-catalog";
import { isAmbiguousOtpPurchase } from "@/lib/services/numbers/otp-suppliers";
import { ORDER_PROVIDERS } from "@/lib/services/order-providers";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * How long a number-plan hold stays live for the operator report. Comfortably
 * past the provider's own delivery window, so a working order never looks
 * abandoned; it is not a release timer.
 */
const NUMBER_HOLD_TTL_MS = 2 * 60 * 60 * 1000;

type ReceiptSource = Pick<
  Order, "id" | "reference" | "productName" | "planLabel" | "service" | "amount" | "status"
>;

/**
 * The response for a purchase, and identically for a replayed one. A retry must
 * be indistinguishable from the original success, or the client cannot tell that
 * its first attempt already bought the number.
 */
function receipt(order: ReceiptSource, balance: number, replayed: boolean) {
  return Response.json({
    ok: true,
    balance,
    replayed,
    pending: order.status === "review" || order.status === "processing",
    ...(order.status === "review" || order.status === "processing"
      ? { message: "This order needs review. Check the order status and wallet balance before retrying." }
      : {}),
    order: {
      id: order.id,
      reference: order.reference,
      productName: order.productName,
      planLabel: order.planLabel,
      service: order.service,
      amount: order.amount,
      status: order.status,
    },
  });
}

async function findRequestOrder(userId: string, requestId: string): Promise<Order | null> {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), eq(orders.requestId, requestId)))
    .limit(1);
  return row ?? null;
}

/** The ledger balance, which is what a receipt has always reported. */
async function currentBalance(userId: string): Promise<number> {
  const [row] = await db
    .select({ balance: users.walletBalance })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.balance ?? 0;
}

/** What the customer can still spend: balance minus funds held for other orders. */
async function spendableBalance(userId: string): Promise<number> {
  const [row] = await db
    .select({ available: sql<number>`${users.walletBalance} - ${users.walletReserved}` })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.available ?? 0;
}

async function placeClaimedNumberOrder(
  userId: string,
  plan: Plan,
  requestId: string,
  otpOfferId?: string,
  expectedPriceNgn?: unknown,
  timing?: { sent?: number; acknowledged?: number; allocated?: number },
): Promise<Response> {
  const intent = fulfilmentIntent(plan.slug);
  if (!intent || (otpOfferId && intent.kind !== "sms")) {
    return Response.json({ ok: false, error: "That plan cannot currently be fulfilled." }, { status: 400 });
  }
  const requestIntent = `${plan.slug}:${otpOfferId ?? "generic"}`;
  const matchesIntent = (order: Order) => order.requestIntent === requestIntent;
  const mismatch = () => Response.json({ ok: false, error: "This request belongs to a different or older order. Check your orders before buying again." }, { status: 409 });

  const existing = await findRequestOrder(userId, requestId);
  if (existing) {
    if (!matchesIntent(existing)) return mismatch();
    if (existing.status === "cancelled") {
      return Response.json({ ok: false, error: "This attempt was not completed. Start a new purchase to try again.", safeToRetry: true }, { status: 409 });
    }
    return receipt(existing, await currentBalance(userId), true);
  }

  if (intent.kind === "sms" && otpRoute() === "fleexa" && !otpOfferId) return Response.json({ ok: false, error: "Choose an app in SMS OTP verification before buying." }, { status: 409 });
  if (await salesPaused(numberLane(plan.slug))) return pausedResponse();
  // A courtesy read, not the spend guard: `reserveWallet` below is what actually
  // decides, under a row lock, whether this account can cover the plan. Asking
  // for `spendableBalance` here means the answer already excludes money held for
  // another order in flight, so the refusal is honest rather than optimistic.
  const current = await spendableBalance(userId);
  if (current < plan.price) {
    return Response.json({ ok: false, error: `Your wallet balance is ₦${current.toLocaleString("en-NG")} — top up to continue.` }, { status: 402 });
  }

  let productName = plan.name;
  if (otpOfferId) {
    let resolved: Awaited<ReturnType<typeof findOtpCheckoutOffer>>;
    try {
      // Reuse the displayed SMS6 quote only for preflight. Fulfilment always
      // fetches fresh stock, exact offer identity and price before supplier spend.
      resolved = await findOtpCheckoutOffer(intent.country, otpOfferId, { refresh: otpRoute() !== "fleexa" });
    } catch {
      return Response.json({ ok: false, error: "The live service could not be confirmed. No order was created or charged.", safeToRetry: true }, { status: 503 });
    }
    const { listing, errorCode } = resolved;
    if (errorCode || !listing || !listing.purchasable || listing.priceNgn !== expectedPriceNgn || !Number.isSafeInteger(listing.priceNgn) || listing.priceNgn < plan.price) {
      return Response.json({
        ok: false,
        error: errorCode ? "The live service could not be confirmed. No order was created or charged." : "That app offer is no longer available at this price. No order was created or charged.",
        safeToRetry: true,
      }, { status: errorCode ? 503 : 409 });
    }
    if (current < listing.priceNgn) return Response.json({ ok: false, error: "Top up your wallet to cover this offer." }, { status: 402 });
    plan = { ...plan, price: listing.priceNgn };
    productName = listing.app;
  }

  const orderId = randomUUID();
  const reference = makeReference("PRY");
  const planLabel = otpOfferId ? `${plan.planLabel} · ${productName}`.slice(0, 120) : plan.planLabel;
  const claimed = await db.insert(orders).values({
    id: orderId,
    reference,
    userId,
    requestId,
    service: plan.service,
    productSlug: plan.slug,
    requestIntent,
    productName: productName,
    planLabel,
    region: plan.region,
    duration: intent.kind === "sms" ? SINGLE_NUMBER_WINDOW : plan.duration,
    amount: plan.price,
    status: "review",
    provider: intent.kind === "sms" ? ORDER_PROVIDERS[otpRoute()] : ORDER_PROVIDERS.fleexa,
    reconciliationNote: "Number order claimed before provider call; nothing has been charged.",
  }).onConflictDoNothing({ target: [orders.userId, orders.requestId] }).returning({ id: orders.id });
  if (claimed.length === 0) {
    const winner = await findRequestOrder(userId, requestId);
    if (winner && !matchesIntent(winner)) return mismatch();
    if (winner && winner.status !== "cancelled") return receipt(winner, await currentBalance(userId), true);
    return Response.json({ ok: false, error: "Check your orders before trying again.", safeToRetry: true }, { status: 409 });
  }

  // Hold the money before the supplier can be reached. Two tabs, a resubmit and
  // a second device all contend here on the account row, so at most one of them
  // per affordable amount gets to spend. This is the check the old
  // `balance < price` read above only pretended to be.
  const reservation = await reserveWallet({
    userId,
    requestId,
    service: plan.service,
    amount: plan.price,
    fingerprint: requestIntent,
    ttlMs: NUMBER_HOLD_TTL_MS,
  });
  if (reservation.kind !== "reserved") {
    // Nothing has been bought and the claim we just wrote must not survive as an
    // order nobody can pay for.
    const reason =
      reservation.kind === "insufficient"
        ? "The wallet could not cover this number when it was reserved; nothing was charged and no provider was contacted."
        : reservation.kind === "ineligible"
          ? "Account unavailable before the provider purchase; nothing was charged."
          : "This attempt key was already used; nothing was charged.";
    await db.update(orders).set({ status: "cancelled", reconciliationNote: reason })
      .where(and(eq(orders.id, orderId), eq(orders.status, "review"))).catch(() => undefined);

    if (reservation.kind === "insufficient") {
      return Response.json(
        { ok: false, error: `Your wallet balance is ₦${reservation.balance.toLocaleString("en-NG")} — top up to continue.` },
        { status: 402 },
      );
    }
    if (reservation.kind === "ineligible") {
      return Response.json({ ok: false, error: "This account cannot start a purchase. Nothing was charged." }, { status: 403 });
    }
    const winner = await findRequestOrder(userId, requestId);
    if (winner && winner.id !== orderId && matchesIntent(winner)) {
      return receipt(winner, await currentBalance(userId), true);
    }
    return Response.json({ ok: false, error: "Check your orders before trying again.", safeToRetry: true }, { status: 409 });
  }
  const holdId = reservation.reservationId;
  await linkReservationToOrder({ reservationId: holdId, orderId }).catch(() => undefined);

  let providerCallStarted = false;
  let fulfilled: FulfilledOrder;
  const markAttempt = async () => {
    await db.transaction(async (tx) => {
      const [account] = await tx.select({ suspendedAt: users.suspendedAt, deletedAt: users.deletedAt })
        .from(users).where(eq(users.id, userId)).for("update").limit(1);
      if (!account || account.suspendedAt || account.deletedAt) throw new Error("Account is not eligible to purchase");
      const [updated] = await tx.update(orders).set({
        reconciliationNote: "Number provider purchase started; funds held and outcome is being tracked. Nothing has been charged.",
      }).where(and(eq(orders.id, orderId), eq(orders.status, "review"))).returning({ id: orders.id });
      if (!updated) throw new Error("Order claim is no longer available");
    });
    providerCallStarted = true;
    if (timing) timing.sent = performance.now();
  };
  let acceptedRef: string | undefined;
  const recordAccepted = async (providerRequestId: string) => {
    // Acceptance outranks a later error, even if persisting the receipt fails.
    if (acceptedRef !== undefined && acceptedRef !== providerRequestId) throw new Error("Conflicting purchase references");
    acceptedRef = providerRequestId;
    if (timing) timing.acknowledged = performance.now();
    const [updated] = await db.update(orders).set({
      providerRequestId,
      reconciliationNote: "Provider accepted the number; delivery and charge are pending review. Nothing has been charged.",
    }).where(and(eq(orders.id, orderId), eq(orders.status, "review"))).returning({ id: orders.id });
    if (!updated) throw new Error("Order claim is no longer available");
  };
  try {
    fulfilled = await fulfillPlan(plan, {
      otpOfferId, onOtpAttempt: markAttempt, onOtpAccepted: recordAccepted,
      onRentalAttempt: markAttempt, onRentalAccepted: recordAccepted,
    });
    if (timing && fulfilled.referenceCode) timing.allocated = performance.now();
    if (acceptedRef !== undefined && acceptedRef !== fulfilled.providerRequestId) throw new Error("Inconsistent purchase receipt");
    if (acceptedRef === undefined && fulfilled.providerRequestId) await recordAccepted(fulfilled.providerRequestId);
  } catch (error) {
    const ambiguous = acceptedRef !== undefined || (providerCallStarted && (intent.kind !== "sms" || isAmbiguousOtpPurchase(error))) ||
      (error instanceof FleexaError && error.code === "AMBIGUOUS_PURCHASE");
    if (ambiguous) {
      // The provider may have bought the number. Keep the funds held (never
      // released, never retried) and park both the order and the hold for a human.
      await db.update(orders).set({
        reconciliationNote: "The number purchase outcome is uncertain. The wallet hold requires reconciliation; nothing was charged and no retry may start.",
      }).where(and(eq(orders.id, orderId), eq(orders.status, "review")));
      await holdForReview({
        reservationId: holdId,
        userId,
        note: "Number purchase outcome uncertain",
      }).catch(() => undefined);
      return Response.json({
        ok: true,
        pending: true,
        balance: await currentBalance(userId),
        order: { id: orderId, reference, productName: productName, planLabel, service: plan.service, amount: plan.price, status: "review" },
        message: "The purchase needs a manual check. Nothing has been charged; do not submit it again yet.",
      }, { status: 202 });
    }

    // A definite non-purchase: nothing to reconcile, so the hold goes back in the
    // same transaction that cancels the claim.
    const released = await db.transaction(async (tx) => {
      await tx.update(orders).set({
        status: "cancelled",
        reconciliationNote: "The provider did not confirm a purchase; the wallet hold was released and nothing was charged.",
      }).where(and(eq(orders.id, orderId), eq(orders.status, "review")));
      return releaseReservation({
        tx,
        reservationId: holdId,
        userId,
        reason: "Provider did not confirm a purchase",
      });
    });
    return Response.json({
      ok: false,
      error: "We couldn't confirm that number offer. Nothing was charged; you can safely start a new attempt.",
      safeToRetry: true,
      balance: released.balance,
    }, { status: 503 });
  }

  try {
    const balance = await db.transaction(async (tx: any) => {
      const [activated] = await tx.update(orders).set({
        status: "active",
        provider: fulfilled.provider,
        providerCostNgn: fulfilled.providerCostNgn,
        providerRequestId: fulfilled.providerRequestId,
        referenceCode: fulfilled.referenceCode,
        otpCode: fulfilled.otpCode,
        ...(fulfilled.otpCode ? { codeReceivedAt: new Date() } : {}),
        expiresAt: fulfilled.expiresAt,
        reconciliationNote: null,
      }).where(and(eq(orders.id, orderId), eq(orders.status, "review"))).returning({ id: orders.id });
      if (!activated) throw new Error("OTP order claim is no longer awaiting activation");
      // Settle the hold with the delivery: the funds were committed before the
      // provider was called, so this cannot be refused for want of money.
      const settled = await settleReservation({
        tx,
        reservationId: holdId,
        userId,
        amount: plan.price,
        description: `${productName} · ${planLabel}`,
        orderId,
        reference,
      });
      if (settled.reservationAlreadyClosed) throw new Error("Number wallet hold was already closed elsewhere");
      return settled.balance;
    });
    void afterPurchase(userId);
    return receipt({
      id: orderId,
      reference,
      productName: productName,
      planLabel,
      service: plan.service,
      amount: plan.price,
      status: "active",
    }, balance, false);
  } catch (error) {
    // A connection error can arrive after the transaction committed. Read back
    // the idempotency row before describing the charge as uncertain.
    const persisted = await findRequestOrder(userId, requestId);
    if (persisted?.status === "active") return receipt(persisted, await currentBalance(userId), true);

    // The provider activation is already confirmed. Rollback leaves the order in
    // review and the accepted provider reference persisted; never buy again or
    // charge based on an uncertain database outcome.
    await db.update(orders).set({
      status: "review",
      providerRequestId: fulfilled.providerRequestId,
      providerCostNgn: fulfilled.providerCostNgn,
      reconciliationNote: "The provider accepted the number but the wallet hold could not be settled; review before charging or releasing.",
    }).where(and(eq(orders.id, orderId), eq(orders.status, "review")));
    // The provider delivered and we owe for it: a hold that could not settle is a
    // human decision, never an automatic release.
    await holdForReview({
      reservationId: holdId,
      userId,
      note: "Provider delivered but the hold could not be settled",
    }).catch(() => undefined);
    return Response.json({
      ok: true,
      pending: true,
      balance: await currentBalance(userId),
      order: { id: orderId, reference, productName: productName, planLabel, service: plan.service, amount: plan.price, status: "review" },
      message: "We could not confirm the wallet charge. Check this order and your balance before retrying.",
    }, { status: 202 });
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const refusal = rateLimitRefusal(await accountReadRateLimiter(`orders-list:${user.id}`));
  if (refusal) return refusal;

  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(50);

  const customerOrders = rows.map((order) => {
    const {
      provider: _provider,
      providerCostNgn: _providerCostNgn,
      providerRequestId: _providerRequestId,
      requestId: _requestId,
      requestIntent: _requestIntent,
      refundCheckedAt: _refundCheckedAt,
      reconciliationNote: _reconciliationNote,
      ...customerOrder
    } = order;
    return customerOrder;
  });
  return Response.json({ ok: true, orders: customerOrders });
}

export async function POST(request: Request) {
  const started = performance.now();
  const begun = await beginPurchase<Record<string, unknown>>(request, {
    bucket: "order-create",
    maxBodyBytes: 2_048,
    copy: { tooFast: "That is a lot of orders in a short time. Please try again in a few minutes." },
  });
  if (!begun.ok) return begun.response;
  const { user, body } = begun;

  const planSlug = body && typeof body === "object" && !Array.isArray(body) ? (body as { planSlug?: unknown }).planSlug : null;
  if (typeof planSlug !== "string" || !planSlug || planSlug.length > 80) return Response.json({ ok: false, error: "Invalid plan." }, { status: 400 });

  // One key per purchase attempt, supplied by the client and stable across a
  // retry of that attempt. Frequency limiting and a disabled button stop a
  // double click, but not a browser retry, a second tab, or a resubmit after a
  // timeout whose first attempt succeeded -- and because fulfilment runs first,
  // each of those used to buy a second real number and debit the wallet twice.
  // A time-based dedupe would be wrong: buying the same plan twice in a row is
  // legitimate for virtual numbers, so the key has to come from the client.
  const rawRequestId = body && typeof body === "object" && !Array.isArray(body) ? (body as { requestId?: unknown }).requestId : null;
  if (typeof rawRequestId !== "string" || !UUID.test(rawRequestId)) {
    return Response.json({ ok: false, error: "Invalid purchase request. Please try again." }, { status: 400 });
  }
  const requestId = rawRequestId.toLowerCase();
  const rawOtpOfferId = body && typeof body === "object" && !Array.isArray(body) ? (body as { otpOfferId?: unknown }).otpOfferId : undefined;
  if (rawOtpOfferId !== undefined && (typeof rawOtpOfferId !== "string" || !/^otp-[a-f0-9]{24}$/.test(rawOtpOfferId))) {
    return Response.json({ ok: false, error: "Invalid app offer." }, { status: 400 });
  }

  try {
    const plan = findPlan(planSlug);

    if (!plan) {
      return Response.json({ ok: false, error: "That plan is no longer available." }, { status: 400 });
    }

    if (typeof rawOtpOfferId === "string") {
      if (!fulfilmentIntent(plan.slug) || fulfilmentIntent(plan.slug)?.kind !== "sms") {
        return Response.json({ ok: false, error: "App-specific offers are only available for single-use numbers." }, { status: 400 });
      }
      const timing: { sent?: number; acknowledged?: number; allocated?: number } = {};
      const response = await placeClaimedNumberOrder(user.id, plan, requestId, rawOtpOfferId, (body as { expectedPriceNgn?: unknown }).expectedPriceNgn, timing);
      // Relative durations only. Acknowledgement can precede number delivery.
      const end = performance.now();
      const metrics = [`checkout;dur=${Math.round(end - started)}`];
      if (timing.sent !== undefined) {
        metrics.push(`preflight;dur=${Math.round(timing.sent - started)}`);
        if (timing.acknowledged !== undefined) metrics.push(`ack;dur=${Math.round(timing.acknowledged - timing.sent)}`);
        if (timing.allocated !== undefined) {
          metrics.push(`allocation;dur=${Math.round(timing.allocated - timing.sent)}`);
          metrics.push(`finalize;dur=${Math.round(end - timing.allocated)}`);
        }
      }
      response.headers.set("Server-Timing", metrics.join(", "));
      return response;
    }

    // Single numbers and rentals both claim before any supplier spend.
    return await placeClaimedNumberOrder(user.id, plan, requestId);
  } catch {
    return Response.json(
      { ok: false, error: "We couldn't complete that order. Please try again." },
      { status: 500 },
    );
  }
}
