"use client";

import { DeliveryCopy } from "./DeliveryCopy";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { AutomaticRefund } from "./AutomaticRefund";
import Link from "next/link";

import { formatNaira } from "@/lib/services/catalog";

type Props = {
  orderId: string;
  status: string;
  expiresAt: string | null;
  amount: number;
  referenceCode: string | null;
  otpCode: string | null;
  service: string;
  /** Server-computed plan eligibility; the server still verifies the final status and debit. */
  singleNumberRefundCandidate?: boolean;
  /** Server-computed: this order's code can be re-read while the window is open. */
  refreshableCode?: boolean;
  /** Server-computed: this order's supplier can send the code to the number again. */
  canResendCode?: boolean;
  initialNow: number;
  /** Service-specific delivery, rendered in the same card as the order status. */
  children?: ReactNode;
  progress?: string | null;
};

/**
 * A number order that never produced a code can be refunded by the customer once
 * its delivery window has passed. The server owns that timing rule — this only
 * decides whether to offer the button, then surfaces whatever the server says.
 * Duplicating the window here would let the two disagree.
 */
function isSelfRefundCandidate(status: string, eligiblePlan: boolean, otpCode: string | null): boolean {
  return (status === "active" || status === "expired") && eligiblePlan && !otpCode;
}

function timeLeft(target: string | null, now: number): string | null {
  if (!target) return null;
  const diff = new Date(target).getTime() - now;
  if (!Number.isFinite(diff) || diff <= 0) return null;
  const totalSeconds = Math.floor(diff / 1000);
  if (totalSeconds >= 86400) {
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    return `${days}d ${hours}h left`;
  }
  if (totalSeconds >= 3600) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return `${hours}h ${minutes}m left`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function OrderActions({
  orderId,
  status,
  expiresAt,
  amount,
  referenceCode,
  otpCode,
  service,
  singleNumberRefundCandidate = false,
  refreshableCode = false,
  canResendCode = false,
  initialNow,
  children,
  progress,
}: Props) {
  const checkNow = useRef<() => void>(() => {});
  const [cooldown, setCooldown] = useState(0);
  const [checking, setChecking] = useState(false);
  const [refundDetected, setRefundDetected] = useState(false);
  // Use the server timestamp for the first render; switch to the browser clock
  // in the interval after hydration.
  const [remaining, setRemaining] = useState<string | null>(() => timeLeft(expiresAt, initialNow));
  const [settledStatus, setSettledStatus] = useState(status);
  const [liveOtp, setLiveOtp] = useState<string | null>(otpCode);
  const [unavailable, setUnavailable] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(service === "numbers" || service === "email-otp");

  const isLiveProvider = refreshableCode;
  const liveWindowOpen = !expiresAt || remaining !== null;
  useEffect(() => {
    if (!expiresAt) return;
    const interval = setInterval(() => setRemaining(timeLeft(expiresAt, Date.now())), 1000);
    return () => clearInterval(interval);
  }, [expiresAt]);

  // Re-read the delivered code while the order is active.
  useEffect(() => {
    if (!isLiveProvider || settledStatus !== "active" || !liveWindowOpen) return;
    let cancelled = false;

    let syncing = false;
    let next = 0;
    let auto = 0;
    const controller = new AbortController();
    async function sync() {
      const now = Date.now();
      if (syncing || cancelled || document.hidden || now < next || (expiresAt && now >= Date.parse(expiresAt))) return;
      syncing = true;
      setChecking(true);
      next = now + 20_500;
      auto = now + 22_000;
      try {
        const response = await fetch(`/api/orders/${orderId}/sync`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (cancelled) return;
        if (!data.ok) throw new Error();
        setUnavailable(data.synced === false && !data.otpCode);
        if (data.otpCode) setLiveOtp(data.otpCode);
        else if (data.refundDetected && singleNumberRefundCandidate) setRefundDetected(true);
        if (data.status && data.status !== settledStatus) setSettledStatus(data.status);
      } catch {
        if (!cancelled) setUnavailable(true);
      } finally {
        syncing = false;
        if (!cancelled) setChecking(false);
      }
    }
    function tick() {
      if (document.hidden) return;
      if (Date.now() >= auto) void sync();
      setCooldown(Math.max(0, Math.ceil((next - Date.now()) / 1000)));
    }
    checkNow.current = () => { void sync(); tick(); };
    const resume = checkNow.current;
    tick();
    document.addEventListener("visibilitychange", resume);
    const interval = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      controller.abort();
      document.removeEventListener("visibilitychange", resume);
      clearInterval(interval);
    };
  }, [orderId, isLiveProvider, settledStatus, liveWindowOpen, expiresAt, singleNumberRefundCandidate]);

  async function requestResend() {
    if (resending) return;
    setResending(true);
    setResendNotice(null);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/resend`, {
        method: "POST",
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (response.ok && data.ok) {
        setResendNotice("Sent again. It can take up to a minute to arrive.");
        return;
      }
      // A cooldown and a number that can no longer receive codes are different
      // problems, so the server's wording is shown rather than a guess.
      setResendNotice(data.error ?? "The code couldn't be sent again just now.");
    } catch {
      setResendNotice("The code couldn't be sent again just now.");
    } finally {
      setResending(false);
    }
  }

  const active = settledStatus === "active";
  const expired = active && expiresAt !== null && !remaining;

  return (
    <div className="grid gap-3.5">
      <div className="rounded-[1.5rem] border border-line bg-[#fffdfa] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-3">
            {service === "numbers"
              ? "Your number & code"
              : service === "esim"
                ? "eSIM activation details"
                : service === "proxies"
                  ? "Proxy credentials"
                  : service === "email-otp"
                    ? "Your temporary inbox"
                    : service === "social"
                      ? "Promotion progress"
                      : service === "accounts"
                        ? "Your account details"
                        : "Your delivery"}
          </p>
          <span className="flex items-center gap-1.5">
            {isLiveProvider && (
              <span className="inline-flex items-center gap-1 rounded-full bg-lav-50 px-2.5 py-1 text-micro font-semibold text-lav-700">
                <span className="h-1 w-1 rounded-full bg-emerald-500" />
                Live
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-micro font-semibold ${
                active
                  ? expired
                    ? "bg-amber-50 text-amber-700"
                    : "bg-emerald-50 text-emerald-700"
                  : settledStatus === "refunded"
                    ? "bg-amber-50 text-amber-700"
                    : "bg-lav-50 text-lav-700"
              }`}
            >
              {active ? (expired ? "Window closed" : "Live") : settledStatus === "refunded" ? "Refunded" : settledStatus}
            </span>
          </span>
        </div>

        {active && remaining && service === "numbers" && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-lav-50 px-3 py-1.5 text-meta font-medium text-lav-700">
            {singleNumberRefundCandidate ? "Delivery window closes in" : "Rental active ·"} {remaining}
          </p>
        )}

        {referenceCode ? (
          <div className="mt-3.5 rounded-2xl border border-line bg-cream/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                {service === "esim" && (
                  <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-3 mb-1">
                    SIM Number (ICCID)
                  </p>
                )}
                <pre className="min-w-0 select-all whitespace-pre-wrap break-all font-sans text-[0.875rem] leading-relaxed text-ink">
                  {referenceCode}
                </pre>
              </div>
              <DeliveryCopy value={referenceCode} label={service === "numbers" ? "Copy number" : service === "esim" ? "Copy ICCID" : "Copy"} />
            </div>
          </div>
        ) : !children ? (
          service === "proxies" && active ? (
            <div className="mt-4 space-y-3 text-[0.8125rem] leading-relaxed text-ink-2">
              <p>Open your proxy slots to extract or reveal their connection details.</p>
              <Link href="/dashboard/proxies" className="inline-flex min-h-11 items-center rounded-xl bg-lav-700 px-4 text-xs font-semibold text-white hover:bg-lav-800">Open proxy slots</Link>
            </div>
          ) : service === "social" ? (
            <p className="mt-4 text-[0.8125rem] leading-relaxed text-ink-2">{progress || "Check the order status and details below for the latest available delivery information."}</p>
          ) : (
            <p className="mt-3 text-[0.8125rem] text-ink-3">{settledStatus === "refunded" ? "This order was refunded." : settledStatus === "review" ? "Delivery needs review. Contact support with your order reference before ordering again." : "Delivery details are not available yet. Check your order status below."}</p>
          )
        ) : null}

        {children && <div className="mt-4 min-w-0">{children}</div>}

        {isLiveProvider && settledStatus === "active" && liveWindowOpen && !liveOtp && (
          <div className="mt-3 rounded-xl bg-lav-50 p-3 text-meta text-lav-800">
            <p role="status">{unavailable ? "Couldn’t confirm delivery. Retrying automatically." : "Waiting for your code · Checking automatically"}</p>
            <button type="button" disabled={checking || cooldown > 0} onClick={() => checkNow.current()}
              className="mt-2 min-h-11 w-full rounded-xl border border-lav-200 bg-white px-3 font-semibold disabled:text-ink-3">
              {checking ? "Checking…" : cooldown ? `Check again in ${cooldown}s` : "Check now"}
            </button>
          </div>
        )}

        {liveOtp && (
          <div role="status" aria-live="polite" className="mt-3 rounded-2xl border border-lav-100 dark:border-line bg-gradient-to-br from-lav-50 to-white dark:from-lav-900/30 dark:to-lav-950/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-micro font-semibold uppercase tracking-[0.14em] text-lav-700">
                Verification code
              </p>
              <DeliveryCopy key={liveOtp} value={liveOtp} label="Copy code" />
            </div>
            <button type="button" onClick={() => setRevealed(true)} aria-label={revealed ? `Verification code ${liveOtp}` : "Reveal verification code"} className="mt-3 flex w-full select-all gap-1.5 text-left">
              {(revealed ? liveOtp : "••••••").split("").map((digit, index) => (
                <span key={index} aria-hidden="true" className="otp-arrive grid h-11 min-w-0 flex-1 place-items-center rounded-lg border border-lav-200 bg-white font-mono text-[1.125rem] font-semibold text-lav-800" style={{ animationDelay: `${index * 70}ms` }}>{digit}</span>
              ))}
            </button>
            {revealed && <button type="button" className="mt-1 min-h-11 text-meta font-semibold text-lav-700" onClick={() => setRevealed(false)}>Hide code</button>}
            {!revealed && <p className="mt-2 text-meta text-ink-3">Tap the code to reveal it.</p>}
          </div>
        )}

        {canResendCode && active && !expired && (
          <div className="mt-3">
            <button
              type="button"
              onClick={requestResend}
              disabled={resending}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-micro font-semibold text-ink-2 hover:border-lav-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resending ? "Asking for a new code…" : "Resend code"}
            </button>
            {resendNotice && (
              <p role="status" aria-live="polite" className="mt-2 text-meta text-ink-2">
                {resendNotice}
              </p>
            )}
          </div>
        )}


      </div>

      <div className="rounded-[1.5rem] border border-lav-200 dark:border-line bg-gradient-to-br from-lav-50 to-white dark:from-lav-900/30 dark:to-lav-950/20 p-5">
        {settledStatus === "refunded" ? (
          <p role="status">Refunded · Check your wallet activity.</p>
        ) : isSelfRefundCandidate(settledStatus, singleNumberRefundCandidate, liveOtp) ? (
          <AutomaticRefund orderId={orderId} amount={amount} due={refundDetected || settledStatus === "expired" || expired} noExpiry={!expiresAt} />
        ) : active || settledStatus === "review" || settledStatus === "processing" ? (
          <p className="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-2">

            {active ? "Your order is active. If it stalls, contact support with your order reference." : "This order is not complete yet. Check its status and contact support with your order reference before trying again."}
          </p>
        ) : (
          <p className="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-2">

            Check the delivery details above. If anything looks wrong, contact support with your order reference.
          </p>
        )}
      </div>
    </div>
  );
}
