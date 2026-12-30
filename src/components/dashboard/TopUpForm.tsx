"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { formatNaira } from "@/lib/services/catalog";
import { PAYSTACK_TOPUP_UPDATED, forgetPaystackTopUp, notifyPaystackTopUpsChanged, readPendingPaystackTopUps, type PendingPaystackTopUp } from "@/lib/payments/paystack-topup-intent";
import { PaystackTopUpFlow } from "@/components/dashboard/PaystackTopUpFlow";
export { AddMoneyButton } from "@/components/dashboard/AddMoneyButton";

export function TopUpForm({ balance, userId, testMode = false }: { balance: number; userId: string; testMode?: boolean }) {
  return <LiveTopUp balance={balance} userId={userId} testMode={testMode} />;
}

function LiveTopUp({ balance, userId, testMode }: { balance: number; userId: string; testMode: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingPaystackTopUp[]>([]);
  const [storageState, setStorageState] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    function restore() {
      try { setPending(readPendingPaystackTopUps(window.localStorage, userId)); setStorageState("ready"); }
      catch { setStorageState("unavailable"); }
    }
    restore();
    window.addEventListener("storage", restore);
    window.addEventListener("pageshow", restore);
    window.addEventListener(PAYSTACK_TOPUP_UPDATED, restore);
    return () => { window.removeEventListener("storage", restore); window.removeEventListener("pageshow", restore); window.removeEventListener(PAYSTACK_TOPUP_UPDATED, restore); };
  }, [userId]);

  function clearAfterReview(reference: string) {
    if (!window.confirm("Only clear this reference after checking your wallet history and, if needed, support. Clearing it does not cancel checkout or stop a payment that is still in flight. Continue?")) return;
    try { forgetPaystackTopUp(window.localStorage, userId, reference); notifyPaystackTopUpsChanged(); }
    catch { setStorageState("unavailable"); }
  }

  return <>
    <section className="rounded-[1.5rem] border border-line dark:border-lav-400/20 bg-[#fffdfa] dark:bg-[#140f22] p-5 sm:p-6 shadow-xs">
      <div className="flex items-center justify-between gap-3"><h2 className="text-[1rem] font-semibold text-ink">Fund your wallet</h2><span className="rounded-full bg-cream dark:bg-lav-950/60 px-2.5 py-1 text-micro font-semibold text-ink-2 dark:text-lav-200">Balance {formatNaira(balance)}</span></div>
      <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">Review your top-up, then choose a payment method at checkout.</p>
      {storageState === "unavailable" && <p role="alert" className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-sm text-rose-700 dark:text-rose-300">Payment recovery storage is unavailable or unreadable. Enable browser storage or contact support before starting a new payment.</p>}
      {pending.length > 0 && <div role="alert" className="mt-4 rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-950/40 p-3 text-meta leading-relaxed text-amber-900 dark:text-amber-200">
        <p>A previous payment needs attention. Check its reference before paying again; clearing a reference does not cancel a payment.</p>
        <ul className="mt-2 grid gap-2">{pending.map((entry) => <li key={entry.reference} className="break-all">
          <strong>{formatNaira(entry.amount)} · {entry.reference}</strong><br />
          <Link className="font-semibold underline" href={`/dashboard/wallet?topup=return&reference=${encodeURIComponent(entry.reference)}`}>Check payment status</Link>
          <button type="button" className="ml-3 font-semibold underline" onClick={() => clearAfterReview(entry.reference)}>Clear after reconciliation</button>
        </li>)}</ul>
      </div>}
      <button type="button" onClick={() => setOpen(true)} disabled={storageState !== "ready" || pending.length > 0} className="btn btn-primary mt-4 w-full !whitespace-normal !py-3.5 !leading-snug disabled:opacity-50">Review a top-up </button>
      <p className="mt-3 flex items-start gap-1.5 text-meta leading-relaxed text-ink-3"> Your wallet is credited only after payment is confirmed.</p>
    </section>
    {open && <PaystackTopUpFlow balance={balance} userId={userId} testMode={testMode} onClose={() => setOpen(false)} />}
  </>;
}
