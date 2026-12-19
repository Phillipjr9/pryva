import { storefrontHidden } from "@/lib/services/storefront";
import { RentalMessages } from "@/components/dashboard/RentalMessages";
import { OrderReport } from "@/components/support/OrderReport";
import { readInstructions } from "@/lib/services/instruction-store";
import { UsageGuide, orderGuide } from "@/components/purchase/UsageGuide";
import { findGiftCardDenomination } from "@/lib/services/gift-cards/brand-catalog";
import { newRentalLink } from "@/lib/services/reorder";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireUser } from "@/lib/identity/auth";
import { db } from "@/db";
import { foxreloadQuotes, orders, proxySlots } from "@/db/schema";
import { eq, and, gt, asc } from "drizzle-orm";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { formatNaira } from "@/lib/services/catalog";
import Link from "next/link";

import { ClientConfirmation } from "./ClientConfirmation";
import { TopupOrderSync } from "./TopupOrderSync";
import { FoxEsimOrderSync } from "./FoxEsimOrderSync";
import { CodeOrderSync } from "./CodeOrderSync";
import { StarsOrderSync } from "./StarsOrderSync";
import { FOXRELOAD_PROVIDER } from "@/lib/services/order-providers";
import { CredentialList } from "./CredentialList";
import { EsimProfile } from "./EsimProfile";
import { OrderActions } from "@/components/dashboard/OrderActions";
import { isUndeliveredSingleNumber } from "@/lib/services/refund-policy";
import { pollsForCode, supportsRentalHistory } from "@/lib/services/order-providers";
import { canResendNumberCode } from "@/lib/services/numbers/otp-resend";
import { syncBoostOrderStatus, type BoostSyncResult } from "@/lib/services/boosts/boost-status";
import { esimQrDataUrl } from "@/lib/services/esim/esim-qr";
import { getOrderProgressMessage } from "@/lib/services/order-progress-copy";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function parseAccounts(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    // A single credential string, or something written before the JSON column.
    return raw.trim() ? [raw] : [];
  }
}

/**
 * One line of delivery progress, in the customer's language.
 *
 * The panel speaks in `remains`; a person wants "340 of 1,000 delivered". Nothing
 * here names where the units come from -- that is a sourcing detail and it has no
 * place on a customer's receipt.
 */
function progressLine(sync: BoostSyncResult, quantity: number | null): string | null {
  if (!sync.synced) return null;
  if (sync.reportedState === "canceled") return "Cancelled · We’re checking your payment and delivery.";
  if (sync.status === "review" && sync.reportedState === "completed") return "We’re verifying the final delivery count.";
  if (sync.reportedState === "pending") return "Queued — delivery has not started yet.";
  if (sync.reportedState === "unknown") return null;
  if (sync.remains !== null && quantity && quantity > 0 && sync.remains <= quantity &&
      (sync.remains > 0 || sync.status === "delivered")) {
    const delivered = Math.max(0, quantity - sync.remains);
    return `${delivered.toLocaleString("en-NG")} of ${quantity.toLocaleString("en-NG")} delivered so far.`;
  }
  if (sync.reportedState === "partial") return "Partial delivery · We’re checking the remaining quantity.";
  if (sync.reportedState === "in_progress") return "Delivery is under way.";
  return null;
}

export default async function OrderDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("/dashboard/orders");

  // Credentials live on this page: never cache the HTML anywhere.
  await connection();

  const { id } = await params;

  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, id), eq(orders.userId, user.id)),
  });

  if (!order) {
    // A wrong or stale order link used to bounce silently to the order list,
    // which looked like the order had vanished. Say so instead: the global 404
    // already offers a way back to the dashboard.
    notFound();
  }

  // Show the exact buyer-visible conditions accepted at checkout, not whatever
  // an operator happens to configure after the order was placed.
  const hasTerms = (order.service === "subscriptions" && ["direct-topup", "login-topup"].includes(order.productSlug)) ||
    (order.service === "esim" && order.productSlug === "foxreload-esim");
  const completedCode = order.productSlug === "digital-code" && order.status === "delivered" && !order.refundedAt;
  const quote = order.provider === FOXRELOAD_PROVIDER && (hasTerms || completedCode)
    ? (await db.select({ terms: foxreloadQuotes.customerTerms, productId: foxreloadQuotes.productId })
      .from(foxreloadQuotes).where(and(eq(foxreloadQuotes.orderId, order.id), eq(foxreloadQuotes.userId, user.id))).limit(1))[0]
    : null;
  const topupTerms = hasTerms ? quote?.terms : null;
  const hidden = await storefrontHidden();

  // Ask the delivery side how far this order has got, for boosts only. Best
  // effort: an unreachable panel leaves the stored status in place rather than
  // failing the order page.
  const boostSync = await syncBoostOrderStatus(order);
  const status = boostSync.status ?? order.status;

  const credentials = parseAccounts(order.accounts);
  // Share the request-time clock with the client for hydration-safe countdowns.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const rentalEnd = order.refundedAt ? null : order.service === "proxies" && status === "active"
    ? (await db.select({ end: proxySlots.expiresAt }).from(proxySlots).where(and(
        eq(proxySlots.orderId, order.id), eq(proxySlots.status, "active"), gt(proxySlots.expiresAt, new Date(now)),
      )).orderBy(asc(proxySlots.expiresAt)).limit(1))[0]?.end
    : (order.service === "esim" && (status === "delivered" || status === "active")) ||
      (status === "active" && ((order.service === "numbers" && order.duration.startsWith("Rent")) ||
        (order.service === "subscriptions" && order.productSlug.startsWith("rent-"))))
      ? order.expiresAt : null;
  const activeTerm = rentalEnd && rentalEnd.getTime() > now ? rentalEnd : null;
  const plans = (order.service === "numbers" ? newRentalLink(order.productSlug)
    : order.service === "proxies" ? "/dashboard/proxies" : order.service === "esim" ? "/dashboard/esim" : "/dashboard/services?category=subscriptions");
  const guide = orderGuide({ service: order.service, productSlug: order.productSlug, status, refundedAt: order.refundedAt });
  const custom = guide ? await readInstructions(guide, order.provider, order.productSlug, quote?.productId) : undefined;
  const progress = progressLine(boostSync, order.quantity ?? null);

  const awaitingNumber = order.service === "numbers" && status === "review";
  const statusColors = {
    active: "info",
    processing: "info",
    review: "warning",
    delivered: "success",
    refunded: "warning",
    expired: "error",
  } as const;

  return (
    <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link
            href="/dashboard/orders"
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-white px-4 text-meta font-semibold text-ink hover:bg-cream"
          >
            All orders
          </Link>
          <div>
            <h1 className="text-[1.5rem] font-medium tracking-tight text-ink sm:text-[1.7rem]">
              Order Details
            </h1>
            <p className="text-[0.875rem] text-ink-2">{order.reference}</p>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="order-2 space-y-6 lg:order-1 lg:col-span-2">
            {order.service === "esim" ? (
              <Card>
                <CardHeader>
                  <CardTitle>Your eSIM</CardTitle>
                </CardHeader>
                <CardContent>
                  <EsimProfile
                    orderId={order.id}
                    qrDataUrl={
                      order.esimActivationCode && status !== "processing"
                        ? await esimQrDataUrl(order.esimActivationCode)
                        : null
                    }
                    activationCode={order.esimActivationCode}
                    installUrl={order.esimInstallUrl}
                    iccid={order.esimIccid}
                    pending={status === "processing" && order.provider !== FOXRELOAD_PROVIDER}
                  />
                  {order.provider === FOXRELOAD_PROVIDER && order.productSlug === "foxreload-esim" && (status === "processing" || status === "review") && <FoxEsimOrderSync orderId={order.id} />}
                </CardContent>
              </Card>
            ) : null}
            <Card>
              <CardHeader>
                <CardTitle>Order Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Product</p>
                    <p className="text-[0.9375rem] font-medium text-ink">
                      {order.productName}
                    </p>
                  </div>
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Service</p>
                    <p className="text-[0.9375rem] font-medium text-ink capitalize">
                      {order.service}
                    </p>
                  </div>
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Plan / package</p>
                    <p className="text-[0.9375rem] font-medium text-ink">{order.planLabel}</p>
                  </div>
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Region</p>
                    <div className="inline-flex items-center gap-2 text-[0.9375rem] font-medium text-ink">
                      <span>{order.region}</span>
                    </div>
                  </div>
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Duration</p>
                    <p className="text-[0.9375rem] font-medium text-ink">
                      {order.duration}
                    </p>
                  </div>
                  {order.targetLink && (
                    <div className="sm:col-span-2">
                      <p className="text-[0.8125rem] text-ink-3 mb-1">Boosted link</p>
                      <a
                        href={order.targetLink}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="break-all text-[0.875rem] font-medium text-lav-700 underline underline-offset-2"
                      >
                        {order.targetLink}
                      </a>
                      {order.quantity ? <span className="ml-2 text-meta text-ink-3">· {order.quantity.toLocaleString("en-NG")} units</span> : null}
                    </div>
                  )}
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Amount</p>
                    <p className="text-[0.9375rem] font-medium text-ink">
                      {formatNaira(order.amount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Status</p>
                    <Badge variant={statusColors[status as keyof typeof statusColors] || "default"}>
                      {awaitingNumber ? "Awaiting confirmation" : status}
                    </Badge>
                  </div>
                  {order.codeReceivedAt && (
                    <div>
                      <p className="text-[0.8125rem] text-ink-3 mb-1">Code confirmed</p>
                      <p className="text-[0.9375rem] font-medium text-ink">
                        {new Date(order.codeReceivedAt).toLocaleString("en-NG", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </p>
                    </div>
                  )}
                </div>
                {topupTerms && <div className="rounded-xl border border-line bg-cream/60 p-3"><p className="text-meta font-semibold text-ink">Purchase restrictions</p><p className="mt-1 whitespace-pre-wrap text-meta text-ink-2">{topupTerms}</p></div>}
                <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-4 text-meta">
                  {/* The order page is a live screen; a receipt is a document. */}
                  <Link prefetch={false} href={`/dashboard/orders/${order.id}/receipt`} className="font-semibold text-lav-700 hover:underline">
                    View or print receipt
                  </Link>
                  <Link prefetch={false} href={`/dashboard/support#ask=${encodeURIComponent(`I need help with order ${order.reference}. `)}`}
                    className="font-semibold text-lav-700 hover:underline">Get order help</Link>
                  {activeTerm && <div id="renewal" className="w-full scroll-mt-24 space-y-2 rounded-xl bg-cream p-4">
                    <p className="font-semibold text-ink">{order.service === "proxies" ? "Next slot expires" : "Service expires"} {activeTerm.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })} (Lagos time)</p>
                    <p className="text-ink-2">Extension unavailable. {order.service === "numbers" ? "A new rental gives you a different number." : "A new purchase won’t extend this service."}</p>
                    {!hidden.includes(order.service) && <Link prefetch={false} className="btn btn-primary" href={plans}>View new plans and prices</Link>}
                  </div>}
                </div>
                {order.service === "accounts" && status === "delivered" && !order.refundedAt && (
                  <p className="mt-3 text-meta text-ink-2">{order.warrantyUntil
                    ? `Replacement warranty ${order.warrantyUntil > new Date() ? "active until" : "expired on"} ${order.warrantyUntil.toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} (Lagos time).`
                    : "Warranty date not recorded. Support can check your coverage."}</p>
                )}
                <div id="order-help" className="scroll-mt-24"><OrderReport orderId={order.id} refunded={!!order.refundedAt || status === "refunded"} /></div>
              </CardContent>
            </Card>

            {credentials.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>Account credentials ({credentials.length})</CardTitle>
                </CardHeader>
                <CardContent>
                  <CredentialList accounts={credentials} format={custom?.format} />
                </CardContent>
              </Card>
            )}

            {status === "refunded" && (
              <Card>
                <CardHeader>
                  <CardTitle>Refunded</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-[0.875rem] text-ink-2">
                    {formatNaira(order.amount)} was returned to your wallet.
                  </p>
                  {credentials.length > 0 && (
                    <div className="mt-3">
                      <CredentialList accounts={credentials} />
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {(status === "processing" || status === "review" || status === "active") && (
              <Card>
                <CardHeader>
                  <CardTitle>{awaitingNumber ? "Awaiting number confirmation" : status === "review" ? "Order needs review" : "Delivery in progress"}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-[0.875rem] text-ink-2">
                    {awaitingNumber ? "Your number has not been confirmed. Funds may be reserved. Do not purchase again. If this persists, use the order help option and include your reference." : getOrderProgressMessage(status)}
                  </p>
                  {progress && <p className="mt-2 text-[0.875rem] font-medium text-ink">{progress}</p>}
                  {order.provider === FOXRELOAD_PROVIDER && order.service === "subscriptions" && order.productSlug === "telegram-stars" && <StarsOrderSync orderId={order.id} />}
                  {order.provider === FOXRELOAD_PROVIDER && order.service === "gift-cards" && order.productSlug === "digital-code" && <CodeOrderSync orderId={order.id} />}
                  {order.provider === FOXRELOAD_PROVIDER && order.service === "subscriptions" && ["direct-topup", "login-topup"].includes(order.productSlug) && <TopupOrderSync orderId={order.id} />}
                  {process.env.FOXRELOAD_CLIENT_CODES_ENABLED === "true" && order.provider === FOXRELOAD_PROVIDER && order.service === "subscriptions" && ["direct-topup", "login-topup", "telegram-stars"].includes(order.productSlug) && <ClientConfirmation orderId={order.id} />}
                </CardContent>
              </Card>
            )}

          </div>

          <div id="delivery" className="order-1 min-w-0 scroll-mt-24 space-y-6 lg:order-2">
            <OrderActions
              key={`${order.id}:${status}:${!!order.otpCode}`}
              orderId={order.id}
              status={status}
              expiresAt={order.expiresAt ? new Date(order.expiresAt).toISOString() : null}
              amount={order.amount}
              referenceCode={order.referenceCode ?? null}
              otpCode={order.otpCode ?? null}
              service={order.service}
              singleNumberRefundCandidate={isUndeliveredSingleNumber(order)}
              refreshableCode={pollsForCode(order)}
              // Decided on the server: the browser gets a boolean, never a name.
              canResendCode={canResendNumberCode(order)}
              initialNow={now}
            />
            {supportsRentalHistory(order) && status === "active" && !order.refundedAt && order.expiresAt && order.expiresAt.getTime() > now && <RentalMessages orderId={order.id} expires={order.expiresAt.getTime()} />}
            {guide && <UsageGuide kind={guide} custom={custom} accountTitle={order.productName} reference={order.reference}
              instructions={guide === "gift-cards" ? findGiftCardDenomination(order.productSlug)?.card.redemptionGuide : undefined} />}
            <Card>
              <CardHeader>
                <CardTitle>Timeline</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-[0.8125rem] text-ink-3 mb-1">Created</p>
                  <p className="text-[0.875rem] text-ink">
                    {new Date(order.createdAt).toLocaleString()}
                  </p>
                </div>
                {order.expiresAt && (
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Expires</p>
                    <p className="text-[0.875rem] text-ink">
                      {new Date(order.expiresAt).toLocaleString()}
                    </p>
                  </div>
                )}
                {order.refundedAt && (
                  <div>
                    <p className="text-[0.8125rem] text-ink-3 mb-1">Refunded</p>
                    <p className="text-[0.875rem] text-ink">
                      {new Date(order.refundedAt).toLocaleString()}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
    </div>
  );
}
