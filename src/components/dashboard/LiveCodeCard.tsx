"use client";

import { useEffect, useMemo, useState } from "react";
import { AutomaticRefund } from "./AutomaticRefund";
import { DeliveryCopy } from "./DeliveryCopy";
import Link from "next/link";

import { formatNaira } from "@/lib/services/catalog";
import { playDeliveryChime, notifyOrderDelivery } from "@/lib/platform/browser-notifications";
import { parsePhoneNumber } from "@/lib/platform/phone-formatter";

export type LiveCode = {
  id: string;
  productName: string;
  planLabel: string;
  region: string;
  amount: number;
  hasCode: boolean;
  autoRefund?: boolean;
  suffix?: string;
  expiresAt: string | null;
  createdAt: string;
};

function remainingSeconds(expiresAt: string | null, now: number): number | null {
  if (!expiresAt) return null;
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) return null;
  return Math.max(0, Math.round((target - now) / 1000));
}

function formatCountdown(seconds: number): string {
  // Rentals and eSIMs run for days. A mm:ss clock would read "5760:00", so
  // anything past an hour switches to a coarse unit instead.
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}d left`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h left`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function PrivateDelivery({ id }: { id: string }) {
  const [delivery, setDelivery] = useState<{ address: string | null; code: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!delivery) return;
    const hide = () => { setDelivery(null); setMessage(""); };
    const timer = setTimeout(hide, 30_000);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
    };
  }, [delivery]);
  async function reveal() {
    setMessage("");
    if (delivery) return setDelivery(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/orders/${id}/delivery`, { method: "POST", cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!document.hidden) setDelivery(data);
    } catch { setMessage("Delivery unavailable. Open the order for updates."); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 space-y-2 text-meta">
    <button type="button" className="btn btn-ghost" disabled={busy} aria-expanded={!!delivery} onClick={reveal}>{delivery ? "Hide details" : busy ? "Checking…" : "Reveal details"}</button>
    {delivery && <>
      {delivery.address && (() => {
        const phone = parsePhoneNumber(delivery.address);
        return (
          <div className="rounded-xl border border-line bg-cream/40 dark:bg-lav-900/20 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-3">Phone number</p>
                {phone.isPhone ? (
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                    {phone.countryCode && (
                      <span className="inline-flex items-center rounded-md bg-lav-100 dark:bg-lav-800/60 px-1.5 py-0.5 font-mono text-xs font-bold text-lav-800 dark:text-lav-200">
                        {phone.countryCode}
                      </span>
                    )}
                    <span className="select-all font-mono text-base sm:text-lg font-bold text-ink">
                      {phone.formattedNational}
                    </span>
                  </div>
                ) : (
                  <span className="select-all break-all font-mono text-base font-semibold text-ink">{delivery.address}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {phone.isPhone && phone.countryCode && (
                  <DeliveryCopy value={phone.formattedNational} label={`Copy ${phone.formattedNational}`} />
                )}
                <DeliveryCopy value={delivery.address} label={phone.isPhone ? "Copy number" : "Copy address"} />
              </div>
            </div>
          </div>
        );
      })()}
      {delivery.code ? (
        <div className="rounded-xl border-2 border-emerald-300 dark:border-emerald-500/40 bg-gradient-to-br from-emerald-50/70 to-white dark:from-emerald-950/20 dark:to-lav-950/20 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-micro font-bold uppercase tracking-[0.14em] text-emerald-800 dark:text-emerald-400">Verification code</p>
            <DeliveryCopy value={delivery.code} label="Copy code" />
          </div>
          <div className="flex w-full select-all gap-1 text-left">
            {delivery.code.split("").map((digit, index) => (
              <span key={index} aria-hidden="true" className="otp-arrive grid h-10 min-w-0 flex-1 place-items-center rounded-lg border border-lav-200 dark:border-lav-500/30 bg-white dark:bg-[#120c1e] font-mono text-lg font-bold text-lav-900 dark:text-lav-100 shadow-2xs" style={{ animationDelay: `${index * 70}ms` }}>{digit}</span>
            ))}
          </div>
        </div>
      ) : <p>Open the order to check for new messages.</p>}
      <p className="text-ink-3">Details hide after 30 seconds.</p>
    </>}
    {message && <p role="status">{message}</p>}
  </div>;
}

type DeliveryState = "waiting" | "ready" | "closed" | "unavailable";

function DeliveryWatch({ id, expiresAt }: { id: string; expiresAt: string }) {
  const [state, setState] = useState<DeliveryState>("waiting");
  useEffect(() => {
    const expiry = Date.parse(expiresAt);
    let stopped = false;
    let attempts = 0;
    let delay = 25_000;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    function schedule() {
      if (stopped || document.hidden || request || !(expiry > Date.now())) return;
      clearTimeout(timer);
      if (attempts >= 12) {
        stopped = true;
        setState("unavailable");
        return;
      }
      timer = setTimeout(check, delay);
    }
    async function check() {
      if (stopped || document.hidden || !(expiry > Date.now())) return;
      attempts++;
      request = new AbortController();
      const timeout = setTimeout(() => request?.abort(), 12_000);
      try {
        const response = await fetch(`/api/orders/${id}/sync?view=dashboard`, {
          cache: "no-store", redirect: "error", signal: request.signal,
        });
        if (stopped) return;
        if ([401, 403, 404].includes(response.status)) {
          stopped = true;
          setState("closed");
          return;
        }
        if (!response.ok) throw new Error();
        const { state: next } = await response.json();
        if (stopped || expiry <= Date.now()) return;
        if (next === "ready" || next === "closed" || next === "unavailable") {
          stopped = true;
          setState(next);
          if (next === "ready") {
            playDeliveryChime();
            notifyOrderDelivery({
              title: "PryvaLogs · Verification Code Received",
              body: "Your activation code is ready on your dashboard.",
              tag: `delivery-${id}`,
            });
          }
          return;
        }
        if (next !== "waiting") throw new Error();
        delay = 25_000;
      } catch {
        delay = Math.min(120_000, delay * 2);
      } finally {
        clearTimeout(timeout);
        request = undefined;
        schedule();
      }
    }
    function visibility() {
      clearTimeout(timer);
      schedule();
    }
    document.addEventListener("visibilitychange", visibility);
    schedule();
    return () => {
      stopped = true;
      request?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [id, expiresAt]);
  return <>
    <p role="status" className={`mt-2 text-meta ${state === "ready" ? "font-semibold text-emerald-700" : "text-ink-3"}`}>
      {state === "ready" ? "Your code has arrived. Reveal details to view it." : state === "closed" ? "Order no longer available here." : state === "unavailable" ? "Automatic checks paused. Open the order for updates." : "Waiting for code · Checking automatically…"}
    </p>
    {state !== "closed" && <PrivateDelivery key={state} id={id} />}
  </>;
}

export function LiveCodeCard({ codes, initialNow, rentals = false }: { codes: LiveCode[]; initialNow: number; rentals?: boolean }) {
  // The server timestamp is serialized with the page, so the first browser
  // render agrees with the HTML even if hydration happens seconds later.
  const [now, setNow] = useState(initialNow);


  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const withTime = useMemo(
    () =>
      codes.map((code) => ({
        ...code,
        secondsLeft: remainingSeconds(code.expiresAt, now),
      })),
    [codes, now],
  );

  return (
    <section aria-labelledby="live-codes-heading" className="grid min-w-0 grid-cols-1 gap-2.5">
      <div className="flex items-center justify-between">
        <h2 id="live-codes-heading" className="text-[1rem] font-semibold">
          {rentals ? "Rental orders" : withTime.some((code) => code.hasCode) ? "Live codes" : "Number orders"}
        </h2>
        <Link
          href="/dashboard/orders"
          className="inline-flex items-center gap-1 text-meta font-semibold text-lav-700 hover:underline"
        >
          All orders
        </Link>
      </div>

      {withTime.map((code) => {
        const expired = code.secondsLeft !== null && code.secondsLeft <= 0;
        const urgent = code.secondsLeft !== null && code.secondsLeft <= 120 && !expired;
        const waiting = !code.hasCode;

        return (
          <div
            key={code.id}
            className="min-w-0 rounded-[1.5rem] border border-line bg-[#fffdfa] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="min-w-0">
                  <p className="[overflow-wrap:anywhere] text-[0.875rem] font-semibold text-ink">
                    {code.productName}{code.suffix && ` · •••• ${code.suffix}`}
                  </p>
                  <p className="[overflow-wrap:anywhere] text-meta text-ink-3">
                    {code.region} · {code.planLabel} · {formatNaira(code.amount)}
                  </p>
                </div>
              </div>

              {waiting ? (
                <span className="shrink-0 rounded-full bg-lav-50 px-2.5 py-1 text-micro font-semibold text-lav-700">
                  {expired ? "Window closed" : code.secondsLeft === null ? "Waiting for code" : formatCountdown(code.secondsLeft)}
                </span>
              ) : code.secondsLeft === null ? (
                <span className="shrink-0 rounded-full bg-lav-50 px-2.5 py-1 text-micro font-semibold text-lav-700">
                  No expiry
                </span>
              ) : (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-micro font-semibold tabular-nums ${
                    expired
                      ? "bg-amber-50 text-amber-700"
                      : urgent
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-50 text-emerald-700"
                  }`}
                >

                  {expired ? "Expired" : formatCountdown(code.secondsLeft)}
                </span>
              )}
            </div>

            {expired && !rentals && waiting && code.autoRefund && <AutomaticRefund orderId={code.id} amount={code.amount} due />}
            {!expired && (!rentals && waiting && code.expiresAt ? <DeliveryWatch id={code.id} expiresAt={code.expiresAt} /> : <PrivateDelivery id={code.id} />)}

            <div className="mt-3 flex items-center justify-between gap-3">
              <Link
                prefetch={false} href={`/dashboard/orders/${code.id}`}
                className="text-meta font-semibold text-lav-700 hover:underline"
              >
                {rentals ? "Messages & order details" : "Open order"}
              </Link>
              {expired && !code.hasCode && (
                <span className="text-meta text-ink-3">
                  Open the order for the final status.
                </span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
