"use client";

import { useMemo, useRef, useState } from "react";
import { WalletSummary } from "@/components/purchase/CheckoutReview";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Lock, Shield, Sparkle } from "@/components/icons";
import { ConfirmationGuide } from "./ConfirmationGuide";
import { orderGuide, type GuideKey } from "@/lib/services/default-instructions";
import { formatNaira, type Plan } from "@/lib/services/catalog";

import { CountryFlag } from "@/components/CountryFlag";
import { ListingArtwork } from "@/components/dashboard/ListingArtwork";
import { hasCountryFlag } from "@/lib/platform/countries";
import { PaymentLoading } from "@/components/ui/PaymentLoading";
import { UnitsStatus } from "@/components/dashboard/UnitsStatus";
import type { ExplorerArtwork } from "@/lib/services/service-explorer";

type Group = { label: string; plans: Plan[] };

type Props = {
  groups: Group[];
  signedIn: boolean;
  userId: string | null;
  walletBalance: number | null;
  nextPath: string;
  otpOfferId?: string;
  unavailableSlugs?: string[];
  /** Customer dashboard presents labels rather than icons. */
  textOnly?: boolean;
  artwork?: ExplorerArtwork;
};

/**
 * An RFC-4122-shaped idempotency key. crypto.randomUUID is only available on a
 * secure origin, and a fallback that returned a constant would be worse than no
 * key at all -- every customer would share one and replay each other's orders.
 */
function newRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = (digits: number) =>
    Math.floor(Math.random() * 16 ** digits).toString(16).padStart(digits, "0");
  const variant = "89ab"[Math.floor(Math.random() * 4)];
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

export function PlanPurchase({ groups, signedIn, userId, walletBalance, nextPath, otpOfferId, unavailableSlugs = [], textOnly = false, artwork }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState(0);
  const plans = useMemo(() => groups[tab]?.plans ?? [], [groups, tab]);
  const [selectedSlug, setSelectedSlug] = useState<string>(
    () => (groups[0]?.plans.find((plan) => plan.popular) ?? groups[0]?.plans[0])?.slug ?? "",
  );
  const [pending, setPending] = useState(false);
  const [reviewRequired, setReviewRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsFunds, setNeedsFunds] = useState(false);
  const [success, setSuccess] = useState<{ id: string; reference: string; name: string; guide: GuideKey | null; review: boolean; reviewMessage: string } | null>(
    null,
  );

  const selected = plans.find((plan) => plan.slug === selectedSlug) ?? plans[0];
  const unavailable = selected ? unavailableSlugs.includes(selected.slug) : false;

  // Persist the request key before a paid call. A lost response or reload must
  // replay the same attempt, not silently create a new supplier purchase.
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  const attemptKey = (slug: string) => `pryva.order.pending.v2.${userId}.${slug}.${otpOfferId ?? "generic"}`;

  function requestIdFor(slug: string): string {
    if (!userId) throw new Error("Account identity is unavailable");
    const current = attempt.current;
    const key = attemptKey(slug);
    if (current && current.key === key) return current.requestId;
    const stored = window.localStorage.getItem(key);
    const requestId = stored && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored)
      ? stored : newRequestId();
    window.localStorage.setItem(key, requestId);
    if (window.localStorage.getItem(key) !== requestId) throw new Error("Could not save order recovery state");
    attempt.current = { key, requestId };
    return requestId;
  }

  function clearAttempt(slug: string) {
    const key = attemptKey(slug);
    if (attempt.current?.key === key && window.localStorage.getItem(key) === attempt.current.requestId) {
      window.localStorage.removeItem(key);
    }
    attempt.current = null;
  }

  function changeTab(index: number) {
    setTab(index);
    const nextPlans = groups[index]?.plans ?? [];
    const preferred = nextPlans.find((plan) => plan.popular) ?? nextPlans[0];
    if (preferred) setSelectedSlug(preferred.slug);
    if (!reviewRequired) setError(null);
    setNeedsFunds(false);
  }

  const submitting = useRef(false);
  async function buy() {
    if (!selected || unavailable || reviewRequired || submitting.current || success) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    setNeedsFunds(false);
    let requestId: string;
    try {
      requestId = requestIdFor(selected.slug);
    } catch (error) {
      if (error instanceof Error && error.message === "prior attempt requires review") {
        setReviewRequired(true);
        setError("A previous purchase attempt may still be processing. Check your orders and contact support before trying again.");
      } else {
        setError("Order recovery storage is unavailable. Enable browser storage before ordering; nothing was purchased.");
      }
      submitting.current = false;
      setPending(false);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ planSlug: selected.slug, requestId, ...(otpOfferId ? { otpOfferId, expectedPriceNgn: selected.price } : {}) }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        safeToRetry?: boolean;
        message?: string;
        order?: { id: string; reference: string; productName: string; status?: string };
      };

      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(nextPath)}`);
        return;
      }
      if (!response.ok || !data.ok || !data.order) {
        if (data.safeToRetry) { try { clearAttempt(selected.slug); } catch { /* keep the existing key */ } }
        if (data.safeToRetry === false) setReviewRequired(true);
        setError(data.error ?? "We couldn't complete that order. Please try again.");
        if (response.status === 402) setNeedsFunds(true);
        return;
      }
      setSuccess({
        id: data.order.id,
        reference: data.order.reference,
        name: data.order.productName,
        guide: orderGuide({ service: selected.service, productSlug: selected.slug, status: data.order.status ?? "", refundedAt: null }),
        review: data.order.status === "review" || data.order.status === "processing",
        reviewMessage: otpOfferId ? "Your number is not confirmed yet. Funds may be reserved. Do not buy again. Open this order for updates or contact support with its reference." : data.message ?? "This order needs review. Check the order status and wallet balance before retrying.",
      });
      // A reviewed order is not settled: preserve its key across reloads.
      if (data.order.status !== "review" && data.order.status !== "processing") {
        try { clearAttempt(selected.slug); } catch { /* replay is safer than a second buy */ }
      }
      // Navigate from the receipt itself. Refreshing the offer here can unmount
      // checkout when the purchase consumes the last available number.
      const pendingOrder = data.order.status === "review" || data.order.status === "processing";
      const target = `/dashboard/orders/${encodeURIComponent(data.order.id)}${pendingOrder ? "" : "#delivery"}`;
      try { router.replace(target); } catch { /* Keep the direct receipt link available. */ }
    } catch {
      setReviewRequired(true);
      setError("The purchase outcome is uncertain. Check your order history and contact support before trying again.");
    } finally {
      window.clearTimeout(timeout);
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <PaymentLoading textOnly={textOnly} show={pending} message="Processing your order..." />
      {success && (
        <div className="card relative overflow-hidden p-7 sm:p-9">
          <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-lav-100 blur-2xl" />
          {!textOnly && <span className="grid h-12 w-12 place-items-center rounded-full bg-lav-100 text-lav-700">
            <Check className="h-6 w-6" />
          </span>}
          <h3 className="mt-5 text-2xl font-medium">{success.review ? (otpOfferId ? "Awaiting confirmation" : "Order needs review.") : "Order complete."}</h3>
          <p className="mt-2 max-w-md text-[0.9375rem] leading-relaxed text-ink-2">
            {success.review ? <>{success.reviewMessage} </> : <><span className="font-semibold text-ink">{success.name}</span> is ready. Opening your delivery details… </>}
            Order reference{" "}
            <span className="rounded-md bg-lav-50 px-1.5 py-0.5 font-mono text-[0.8125rem] text-lav-700">
              {success.reference}
            </span>
            .
          </p>
          <a href={`/dashboard/orders/${encodeURIComponent(success.id)}${success.review ? "" : "#delivery"}`} className="btn btn-primary mt-4 w-full">
            {success.review ? "View order status" : otpOfferId ? "Open number & code" : "Open delivery details"}
          </a>
          {success.guide && !success.review && <ConfirmationGuide kind={success.guide} reference={success.reference} />}
        </div>
      )}

      {!success && (
        <div id="buy" className="scroll-mt-28">
          {groups.length > 1 && (
            <div className="mb-6 inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-line bg-white/70 p-1">
              {groups.map((group, index) => (
                <button
                  key={group.label}
                  type="button"
                  onClick={() => changeTab(index)}
                  className={`tap-row rounded-full px-3 py-1.5 text-meta font-semibold transition-all sm:px-4 sm:py-2 sm:text-[0.8125rem] ${
                    tab === index
                      ? "bg-ink text-white shadow-sm"
                      : "text-ink-2 hover:bg-lav-50 hover:text-lav-700"
                  }`}
                >
                  {group.label}
                </button>
              ))}
            </div>
          )}

          <div className={`grid ${textOnly ? "grid-cols-1 min-[480px]:grid-cols-2" : "grid-cols-2"} gap-2.5 sm:gap-3.5 xl:grid-cols-3`}>
            {plans.map((plan) => {
              const isSelected = plan.slug === selected?.slug;
              return (
                <button
                  key={plan.slug}
                  type="button"
                  onClick={() => {
                    setSelectedSlug(plan.slug);
                    if (!reviewRequired) setError(null);
                    setNeedsFunds(false);
                  }}
                  aria-pressed={isSelected}
                  className={`group relative flex flex-col rounded-2xl border p-3.5 text-left transition-all duration-300 sm:rounded-3xl sm:p-5 ${
                    isSelected
                      ? "border-lav-400 bg-gradient-to-b from-white via-white to-lav-50/40 dark:from-[#181228] dark:via-[#181228] dark:to-lav-900/30 dark:ring-lav-500/40 shadow-[var(--shadow-card)] ring-2 ring-lav-300/80 -translate-y-0.5"
                      : "border-lav-200/80 dark:border-line bg-white/80 dark:bg-[#140f22] hover:-translate-y-0.5 hover:border-lav-300 hover:bg-white hover:shadow-soft"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {(plan.artwork || artwork) && (
                        <div className="shrink-0">
                          <ListingArtwork artwork={plan.artwork ?? artwork!} name={plan.name} />
                        </div>
                      )}
                      <div>
                        <span className="flex items-center gap-1.5 text-[0.9375rem] font-semibold text-ink">
                          {!textOnly && hasCountryFlag(plan.region) && (
                            <CountryFlag region={plan.region} size={18} decorative />
                          )}
                          {plan.name}
                        </span>
                        <span className="mt-0.5 block text-meta text-ink-3">{plan.planLabel}</span>
                      </div>
                    </div>
                    {textOnly ? (isSelected && <span className="shrink-0 text-micro font-semibold text-lav-700">Selected</span>) : <span
                      className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors ${
                        isSelected
                          ? "border-lav-700 bg-lav-700 text-white"
                          : "border-line text-transparent"
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </span>}
                  </div>

                  <div className="mt-2.5 flex items-end gap-2 sm:mt-4">
                    <span className="text-[1rem] font-semibold leading-none tracking-tight sm:text-[1.55rem]">
                      {formatNaira(plan.price)}
                    </span>
                    {plan.compareAt && (
                      <span className="pb-0.5 text-meta text-ink-3 line-through">
                        {formatNaira(plan.compareAt)}
                      </span>
                    )}
                  </div>
                  <span className="mt-1.5 text-meta text-ink-3">{plan.duration}</span>
                  <span className="mt-2 block w-full sm:mt-3"><UnitsStatus stock={plan.stock} /></span>

                  <ul className="mt-2.5 space-y-1 sm:mt-4 sm:space-y-1.5">
                    {/* Past the first two, the list is a detail: on a phone it is
                        what makes each card taller than the product deserves. */}
                    {plan.features.map((feature, index) => (
                      <li
                        key={feature}
                        className={`${index >= 2 ? "hidden sm:flex" : "flex"} items-start gap-1.5 text-meta text-ink-2 sm:text-[0.8125rem]`}
                      >
                        {!textOnly && <Check className="mt-0.5 h-3 w-3 shrink-0 text-lav-500" />}
                        {feature}
                      </li>
                    ))}
                  </ul>

                  {plan.badge && (
                    <span className="absolute -top-2.5 right-4 inline-flex items-center gap-1 rounded-full bg-lav-100 px-2.5 py-1 text-micro font-bold uppercase tracking-[0.1em] text-lav-700">
                      {!textOnly && <Sparkle className="h-2.5 w-2.5" />}
                      {plan.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex flex-col gap-4 rounded-3xl border border-line bg-gradient-to-br from-white to-lav-50/70 dark:from-[#140f22] dark:to-lav-950/30 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-start gap-3.5">
              {(selected?.artwork || artwork) && (
                <div className="hidden shrink-0 sm:block">
                  <ListingArtwork artwork={selected?.artwork ?? artwork!} name={selected?.name ?? ""} />
                </div>
              )}
              <div>
                <p className="text-meta font-semibold uppercase tracking-[0.16em] text-ink-3">
                  Your selection
                </p>
                <p className="mt-1 text-[0.9375rem] font-semibold text-ink">
                  {selected ? `${selected.name} · ${selected.planLabel}` : "Choose a plan"}
                </p>
                {selected && <p className="mt-1 text-meta text-ink-2">{selected.duration}</p>}
                {otpOfferId && <p className="mt-1 text-meta text-ink-2">One SMS verification only. This is not a rental.</p>}
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-3">
                  <span className="inline-flex items-center gap-1">
                    {!textOnly && <Shield className="h-3 w-3 text-lav-500" />} Support for delivery issues
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {!textOnly && <Lock className="h-3 w-3 text-lav-500" />} Secure Naira checkout
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <div className="flex items-center gap-3 sm:justify-end">
                <span className="text-meta text-ink-3">Total</span>
                <span className="text-[1.5rem] font-semibold leading-none">
                  {selected ? formatNaira(selected.price) : "—"}
                </span>
              </div>
              {signedIn && selected && !unavailable && <WalletSummary resume={userId ? { userId } : undefined} amount={selected.price} balance={walletBalance} />}
              {unavailable ? (
                <p role="status" className="max-w-xs text-meta font-medium text-ink-2">This plan is temporarily unavailable to order.</p>
              ) : signedIn ? (
                <button
                  type="button"
                  onClick={buy}
                  disabled={pending || !selected || reviewRequired}
                  className="btn btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {pending ? "Processing…" : "Pay from wallet"}
                  {!textOnly && !pending && <ArrowRight className="h-4 w-4" />}
                </button>
              ) : (
                <Link
                  href={`/login?next=${encodeURIComponent(nextPath)}`}
                  className="btn btn-primary w-full sm:w-auto"
                >
                  Sign in to buy
                  {!textOnly && <ArrowRight className="h-4 w-4" />}
                </Link>
              )}
              {error && (
                <p className="max-w-xs text-right text-meta font-medium text-rose-600">
                  {error}
                  {needsFunds && (
                    <>
                      {" "}
                      <Link href="/dashboard/wallet" className="underline">
                        Top up your wallet
                      </Link>
                    </>
                  )}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
