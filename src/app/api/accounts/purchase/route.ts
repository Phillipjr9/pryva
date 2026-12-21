import { MAX_ACCOUNT_QUANTITY as MAX_QUANTITY } from "@/lib/services/accounts/stock";
import { safeUnitCount } from "@/lib/services/service-units";
import { checkMargin, MARGIN_BLOCKED_MESSAGE } from "@/lib/services/margin-guard";
import { salesPaused, pausedResponse } from "@/lib/services/sales-controls";
import { afterPurchase, beginPurchase } from "@/lib/checkout/purchase";
import { creditWalletInTx, makeReference } from "@/lib/payments/wallet";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, gte, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, users, walletTransactions } from "@/db/schema";
import {
  accountFundingMicros,
  getMarketplaceListing,
  MarketplaceError,
  purchaseMarketplaceListing,
  supportsPromoCodes,
} from "@/lib/services/accounts/marketplace-suppliers";
import { isMarketplaceCheckoutConfigured } from "@/lib/services/accounts/marketplace-policy";
import { isManualSlug } from "@/lib/services/accounts/manual-catalog";
import { ACCOUNTS_PROVIDER } from "@/lib/services/order-providers";
import { AccsZoneError, validatePromo } from "@/lib/providers/accszone";
import { usdCents, usdMicros } from "@/lib/payments/supplier-money";
import { fulfilmentLabel } from "@/lib/services/warranty";
import { applyPromoDiscount, priceMarketplaceListing } from "@/lib/services/accounts/marketplace-pricing";
import { MIN_ORDER_NGN } from "@/lib/services/pricing";
import { logger } from "@/lib/platform/logger";
import { formatNaira } from "@/lib/services/catalog";

export const dynamic = "force-dynamic";
export const maxDuration = 60;


const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Order = typeof orders.$inferSelect;

class InsufficientBalance extends Error {}
class PendingPurchase extends Error {
  constructor(public readonly reference: string) { super("Previous purchase needs review"); }
}

// Scope the client-generated idempotency key to the authenticated user, so two
// users cannot deliberately reuse one supplier client_reference. This UUID is
// stable across retries of the same client request.
function scopedReference(userId: string, requestId: string): string {
  const hex = createHash("sha256").update(`${userId}\0${requestId.toLowerCase()}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function pendingResponse(reference: string, id?: string) {
  return NextResponse.json({
    pending: true,
    order: { ...(id ? { id } : {}), reference },
    message: "This purchase needs review. Your wallet may have been charged; do not place it again. Check your orders or contact support with this reference.",
  }, { status: 202 });
}

function distinctCredentials(items: string[]) {
  return new Set(items.map(item => item.trim())).size === items.length;
}

function existingResponse(order: Order, slug: string, quantity: number) {
  if (order.productSlug !== slug || order.planLabel !== `${quantity} × account`) {
    return NextResponse.json({ error: "This request ID belongs to a different purchase." }, { status: 409 });
  }
  if (order.refundedAt || order.status === "refunded") {
    return NextResponse.json({ error: "This order was refunded. Start a new purchase to try again.", order: { id: order.id, reference: order.reference } }, { status: 409 });
  }
  // A hand-sourced order in `processing` is not ambiguous — no supplier call was
  // made, so there is nothing to reconcile. Say it is being prepared instead of
  // warning that the wallet "may have been charged".
  if (order.provider === "manual" && order.status === "processing") {
    return NextResponse.json({
      ok: true,
      preparing: true,
      order: { id: order.id, reference: order.reference },
      quantity,
      totalNgn: order.amount,
      message: "Your order is confirmed and being prepared. Your credentials appear on the order page as soon as they are ready.",
    });
  }
  if (order.status === "delivered" && order.accounts) {
    try {
      const accounts: unknown = JSON.parse(order.accounts);
      if (Array.isArray(accounts) && accounts.length === quantity && accounts.every((item) => typeof item === "string" && item.trim() && item.trim() !== "********") && distinctCredentials(accounts)) {
        return NextResponse.json({ ok: true, order: { id: order.id, reference: order.reference }, listing: order.productName, quantity, accounts, totalNgn: order.amount });
      }
    } catch { /* An unreadable receipt requires review, not another purchase. */ }
  }
  return pendingResponse(order.reference, order.id);
}

async function markForReview(orderId: string, reference: string) {
  try {
    await db.update(orders).set({ status: "review" })
      .where(and(eq(orders.id, orderId), eq(orders.status, "processing"), isNull(orders.refundedAt)));
  } catch {
    // Leaving the order in processing also blocks automatic/admin refunds.
    logger.error("Marketplace order could not be marked for review", { reference });
  }
}

/**
 * Atomically reserve the wallet debit, order and ledger entry before sending a
 * single upstream purchase. The provider contract has not been verified, so
 * every uncertain or rejected outcome is held for manual reconciliation rather
 * than retried or automatically refunded. Live checkout is disabled by default.
 */
export async function POST(request: NextRequest) {
  const begun = await beginPurchase<{ slug?: unknown; quantity?: unknown; promoCode?: unknown; expectedTotalNgn?: unknown; requestId?: unknown }>(
    request,
    {
      bucket: "accounts-purchase",
      maxBodyBytes: 4_096,
      copy: {
        unauthorized: "Please sign in to buy accounts.",
        // This route used to say how long the wait was; the shared limiter knows
        // the window, so it keeps saying it rather than falling back to "later".
        rateLimited: (retryAfterMs) => `Too many attempts. Try again in ${Math.max(1, Math.ceil(retryAfterMs / 1000))}s.`,
      },
      supplierGate: {
        open: isMarketplaceCheckoutConfigured,
        message: "Account purchases are temporarily unavailable.",
      },
    },
  );
  if (!begun.ok) return begun.response;
  const { user } = begun;
  if (!begun.body || typeof begun.body !== "object" || Array.isArray(begun.body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const body = begun.body;

  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  const quantity = typeof body.quantity === "number" ? body.quantity : Number(body.quantity);
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  if (!slug || slug.length > 80 || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY || !UUID.test(requestId)) {
    return NextResponse.json({ error: "Invalid listing, quantity or request ID." }, { status: 400 });
  }
  if (body.promoCode != null && (typeof body.promoCode !== "string" || body.promoCode.trim().length > 40)) {
    return NextResponse.json({ error: "Invalid promo code." }, { status: 400 });
  }
  const promoCode = typeof body.promoCode === "string" ? body.promoCode.trim().toUpperCase() : "";
  const clientReference = scopedReference(user.id, requestId);
  const reference = `MKT-${clientReference.replace(/-/g, "").slice(0, 28)}`;
  // Legacy manual tokens remain recognizable for existing-order replays.
  const isManual = isManualSlug(slug);

  // A repeat of the same request must not call the supplier a second time, even
  // when the listing or provider is no longer available.
  try {
    const [previous] = await db.select().from(orders)
      .where(and(eq(orders.userId, user.id), eq(orders.reference, reference))).limit(1);
    if (previous) return existingResponse(previous, slug, quantity);
  } catch {
    return pendingResponse(reference);
  }

  if (!Number.isSafeInteger(body.expectedTotalNgn) || Number(body.expectedTotalNgn) <= 0) {
    return NextResponse.json({ error: "Reload to confirm the current total before paying." }, { status: 400 });
  }

  if (isManual) {
    return NextResponse.json({ error: "This listing is no longer available. No payment was taken." }, { status: 410 });
  }

  if (await salesPaused("accounts", slug.startsWith("p1:") ? "source:p1" : "source:p2")) return pausedResponse();
  let listing;
  let price;
  let appliedPromo: string | undefined;
  try {
    listing = await getMarketplaceListing(slug);
    if (listing.slug !== slug || !listing.title.trim() || listing.title.length > 160 ||
        usdCents(listing.priceUsd) <= 0 ||
        (listing.category?.length ?? 0) > 80 ||
        !Number.isSafeInteger(listing.minQuantity) || listing.minQuantity < 1 || listing.minQuantity > MAX_QUANTITY) {
      throw new Error("Invalid supplier listing");
    }
    if (quantity < listing.minQuantity) {
      return NextResponse.json({
        error: `This item has a minimum order of ${listing.minQuantity}.`,
        minQuantity: listing.minQuantity,
      }, { status: 400 });
    }
    if (!listing.available) {
      return NextResponse.json({ error: "This item is not available right now." }, { status: 409 });
    }
    if (!safeUnitCount(listing.maxQuantity) || listing.maxQuantity < listing.minQuantity) {
      return NextResponse.json({ error: "Order limits could not be confirmed. No payment was taken." }, { status: 409 });
    }
    if (quantity > listing.maxQuantity) {
      return NextResponse.json({
        error: `The most you can order at once is ${listing.maxQuantity}.`,
        maxQuantity: listing.maxQuantity,
      }, { status: 400 });
    }
    if (safeUnitCount(listing.stock) === null) {
      return NextResponse.json({ error: "Stock could not be confirmed. Please try again later. No payment was taken." }, { status: 409 });
    }
    // A confirmed supplier count must cover the requested basket.
    if (listing.stock !== null && listing.stock < quantity) {
      return NextResponse.json({ error: `Only ${listing.stock} left in stock.`, available: listing.stock }, { status: 409 });
    }
    price = await priceMarketplaceListing({
      unitPriceUsd: listing.priceUsd,
      quantity,
      categoryTitle: listing.category ?? undefined,
      subcategoryTitle: listing.subcategory ?? undefined,
    });
    let requiredMicros = slug.startsWith("p2:") ? usdMicros(listing.priceUsd) * quantity : 0;
    if (promoCode) {
      // Only one source publishes a promo API. Refuse the code rather than
      // silently charging the undiscounted price a customer was shown.
      if (!supportsPromoCodes(slug)) {
        return NextResponse.json({ error: "Promo codes do not apply to this item." }, { status: 409 });
      }
      // Do not silently charge the non-discounted price if validation changed.
      try {
        const promo = await validatePromo(promoCode, usdCents(listing.priceUsd) * quantity / 100);
        const discounted = applyPromoDiscount(price, promo.discount);
        if (discounted.totalNgn >= price.totalNgn) throw new Error("Promo unavailable");
        price = discounted;
        requiredMicros -= usdMicros(promo.discount);
        appliedPromo = promoCode;
      } catch (error) {
        if (error instanceof AccsZoneError && error.status === 429) {
          const wait = error.retryAfterSeconds ?? 60;
          return NextResponse.json({ error: `Promo checks are paused. Try again in ${wait} seconds. Your wallet was not charged.` },
            { status: 429, headers: { "Retry-After": String(wait) } });
        }
        return NextResponse.json({ error: "That promo is no longer available. Review your total before ordering." }, { status: 409 });
      }
    }
    if (slug.startsWith("p2:")) {
      const funds = await accountFundingMicros();
      if (funds === null || !Number.isSafeInteger(requiredMicros) || requiredMicros < 0 || funds < requiredMicros) {
        return NextResponse.json({ error: "This offer cannot be confirmed. Choose another listing or try later. No payment was taken." }, { status: 409 });
      }
    }
  } catch (error) {
    const status = error instanceof MarketplaceError && error.code === "listing_not_found" ? 404 : 502;
    return NextResponse.json({ error: "Could not verify this listing. Please try again later." }, { status });
  }
  if (!Number.isSafeInteger(price.totalNgn) || price.totalNgn > 2_147_483_647 || price.totalNgn <= 0) {
    return NextResponse.json({ error: "Could not verify the order price." }, { status: 502 });
  }
  if (price.totalNgn < MIN_ORDER_NGN) {
    return NextResponse.json({ error: `Minimum order is ${formatNaira(MIN_ORDER_NGN)}. Add a second unit or pick a bigger listing.`, minimumOrderNgn: MIN_ORDER_NGN, totalNgn: price.totalNgn }, { status: 400 });
  }

  // A display fallback is never a verified funding rate. Apply the floor
  // after promotion validation, before the first debit or supplier purchase.
  const cost = Math.ceil(price.exactCostNgn);
  if (price.fxSource === "fallback" || !checkMargin(price.totalNgn, cost).ok) {
    return NextResponse.json({ error: MARGIN_BLOCKED_MESSAGE }, { status: 409 });
  }
  if (body.expectedTotalNgn !== price.totalNgn) {
    return NextResponse.json({ code: "price_changed", totalNgn: price.totalNgn, error: "Confirm the updated total before paying." }, { status: 409 });
  }

  let orderId: string;
  try {
    const reservation = await db.transaction(async (tx) => {
      // Serializes competing checkout intents for a user across app instances.
      // It prevents a second order while an earlier one needs reconciliation.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${user.id}))`);
      const [previous] = await tx.select().from(orders)
        .where(and(eq(orders.userId, user.id), eq(orders.reference, reference))).limit(1);
      if (previous) return { previous };
      const [unresolved] = await tx.select().from(orders).where(and(
        eq(orders.userId, user.id), eq(orders.provider, "accounts"),
        or(eq(orders.status, "processing"), eq(orders.status, "review")),
        isNull(orders.refundedAt),
      )).limit(1);
      if (unresolved) throw new PendingPurchase(unresolved.reference);
      const [updated] = await tx.update(users)
        .set({ walletBalance: sql`${users.walletBalance} - ${price.totalNgn}` })
        // Availability, not balance: money held for another in-flight purchase is
        // in `wallet_balance` but is already spoken for.
        .where(and(
          eq(users.id, user.id),
          sql`${users.walletBalance} - ${users.walletReserved} >= ${price.totalNgn}`,
          isNull(users.suspendedAt),
          isNull(users.deletedAt),
        ))
        .returning({ balance: users.walletBalance });
      if (!updated) throw new InsufficientBalance();
      const [created] = await tx.insert(orders).values({
        reference, userId: user.id, service: "accounts", productSlug: listing.slug,
        productName: listing.title, planLabel: `${quantity} × account`,
        region: listing.group ?? "Global", duration: fulfilmentLabel(listing.fulfilment),
        amount: price.totalNgn, status: "processing",
        provider: ACCOUNTS_PROVIDER,
        providerRequestId: clientReference,
      }).returning({ id: orders.id });
      if (!created) throw new Error("Order insert failed");
      await tx.insert(walletTransactions).values({
        userId: user.id, orderId: created.id, type: "debit", amount: price.totalNgn,
        balanceAfter: updated.balance, reference,
        description: `Accounts purchase — ${listing.title}${appliedPromo ? ` (promo ${appliedPromo})` : ""}`.slice(0, 200),
      });
      return { orderId: created.id };
    });
    if (reservation.previous) return existingResponse(reservation.previous, slug, quantity);
    orderId = reservation.orderId!;
    void afterPurchase(user.id);

  } catch (error) {
    if (error instanceof InsufficientBalance) {
      return NextResponse.json({ error: "Insufficient wallet balance.", required: price.totalNgn }, { status: 402 });
    }
    if (error instanceof PendingPurchase) return pendingResponse(error.reference);
    // A lost database COMMIT response is ambiguous too. Never assert that no
    // charge occurred; the stable reference lets support find the reservation.
    logger.error("Marketplace reservation needs reconciliation", { reference });
    return pendingResponse(reference);
  }

  let purchase;
  try {
    // Lock the account at the provider boundary. An already-started supplier
    // purchase cannot be cancelled by a later suspension; preserve its receipt.
    const eligible = await db.transaction(async (tx) => {
      const [account] = await tx.select({ suspendedAt: users.suspendedAt, deletedAt: users.deletedAt })
        .from(users).where(eq(users.id, user.id)).for("update").limit(1);
      if (!account || account.suspendedAt || account.deletedAt) return false;
      const [started] = await tx.update(orders).set({ reconciliationNote: "Marketplace supplier purchase started; outcome requires tracking." })
        .where(and(eq(orders.id, orderId), eq(orders.status, "processing"), isNull(orders.refundedAt)))
        .returning({ id: orders.id });
      if (!started) throw new Error("Marketplace purchase claim unavailable");
      return true;
    });
    if (!eligible) {
      await markForReview(orderId, reference);
      return pendingResponse(reference, orderId);
    }
    purchase = await purchaseMarketplaceListing({ listing, quantity, clientReference, promoCode: appliedPromo,
      onOrderCreated: async referenceCode => {
        const [saved] = await db.update(orders).set({ referenceCode })
          .where(and(eq(orders.id, orderId), eq(orders.userId, user.id), eq(orders.productSlug, slug),
            eq(orders.providerRequestId, clientReference), eq(orders.status, "processing"),
            isNull(orders.refundedAt), isNull(orders.referenceCode))).returning({ id: orders.id });
        if (!saved) throw new Error("Receipt checkpoint unavailable");
      },
    });
  } catch (error) {
    if (slug.startsWith("p2:") && error instanceof MarketplaceError && error.confirmedRefusal && !error.ambiguous) {
      try {
        const reversed = await db.transaction(async (tx) => {
          const [claimed] = await tx.update(orders).set({
            status: "refunded", refundedAt: new Date(), reconciliationNote: `Purchase refused: ${error.code}. Wallet refunded.`,
          }).where(and(eq(orders.id, orderId), eq(orders.userId, user.id), eq(orders.service, "accounts"),
            eq(orders.providerRequestId, clientReference), eq(orders.status, "processing"), isNull(orders.refundedAt),
            isNull(orders.accounts), isNull(orders.referenceCode))).returning({ amount: orders.amount });
          if (!claimed) return false;
          const [debit] = await tx.select({ id: walletTransactions.id }).from(walletTransactions).where(and(
            eq(walletTransactions.orderId, orderId), eq(walletTransactions.userId, user.id),
            eq(walletTransactions.type, "debit"), eq(walletTransactions.amount, claimed.amount),
            eq(walletTransactions.reference, reference))).limit(1);
          if (!debit) throw new Error("Missing matching debit");
          await creditWalletInTx(tx, { userId: user.id, orderId, amount: claimed.amount, type: "refund",
            description: "Account purchase declined · wallet refunded", reference: makeReference("RFB") });
          return true;
        });
        if (reversed) return NextResponse.json({ refunded: true, order: { id: orderId, reference },
          error: "This order could not be fulfilled. The full amount was returned to your wallet." }, { status: 409 });
      } catch { logger.error("Marketplace reversal requires review", { reference }); }
    }
    // An ambiguous outcome means the supplier may already have taken our money.
    // Hold the order for review: never retry, never auto-refund.
    logger.warn("Marketplace purchase requires reconciliation", {
      reference,
      code: error instanceof MarketplaceError ? error.code : "unknown_error",
      ambiguous: error instanceof MarketplaceError ? error.ambiguous : false,
    });
    await markForReview(orderId, reference);
    return pendingResponse(reference, orderId);
  }

  // Preserve partial credentials for support/customer review, but call delivery
  // complete only when the upstream receipt contains the requested quantity.
  const accounts = Array.isArray(purchase?.accounts)
    ? purchase.accounts.filter((item): item is string => typeof item === "string" && Boolean(item.trim()) && item.trim() !== "********")
    : [];
  const supplierOrder = typeof purchase?.supplierOrder === "string" && purchase.supplierOrder.trim()
    ? purchase.supplierOrder.trim().slice(0, 160)
    : null;
  const complete = accounts.length === quantity && distinctCredentials(accounts) && supplierOrder !== null;
  try {
    const [saved] = await db.update(orders).set({
      status: complete ? "delivered" : "review", referenceCode: supplierOrder,
      warrantyUntil: complete && Number.isSafeInteger(listing.warrantyDays) && listing.warrantyDays > 0 && listing.warrantyDays <= 365
        ? new Date(Date.now() + listing.warrantyDays * 86_400_000) : null,
      providerCostNgn: complete ? cost : null,
      accounts: accounts.length ? JSON.stringify(accounts) : null,
    }).where(and(eq(orders.id, orderId), eq(orders.status, "processing"), isNull(orders.refundedAt)))
      .returning({ id: orders.id });
    if (!saved) return pendingResponse(reference, orderId);
  } catch {
    // Never log credentials; return them to the authenticated purchaser if the
    // receipt was complete, and leave a durable processing/review trail.
    logger.error("Marketplace delivery could not be saved", { reference });
    await markForReview(orderId, reference);
    if (complete) return NextResponse.json({
      ok: true, order: { id: orderId, reference }, listing: listing.title, quantity,
      accounts, totalNgn: price.totalNgn,
      warning: "We could not save these credentials. Copy them now and contact support with your reference.",
    });
    return pendingResponse(reference, orderId);
  }
  if (!complete) return pendingResponse(reference, orderId);
  void afterPurchase(user.id);
  return NextResponse.json({
    ok: true, order: { id: orderId, reference }, listing: listing.title, quantity,
    accounts, totalNgn: price.totalNgn, discountNgn: price.discountNgn, promoCode: appliedPromo ?? null,
  });
}
