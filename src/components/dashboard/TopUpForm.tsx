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

  return (
    <>
      <section className="rounded-[1.5rem] border border-lav-200/80 dark:border-lav-400/20 bg-gradient-to-br from-white via-lav-50/20 to-cream/40 dark:from-[#140f22] dark:to-[#181128] p-5 sm:p-6 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-xl bg-lav-100 dark:bg-lav-950 text-lav-700 dark:text-lav-300 font-bold text-xs shadow-xs">
              ₦
            </span>
            <h2 className="text-base font-bold text-ink">Fund your wallet</h2>
          </div>
          <span className="rounded-full border border-lav-200/80 bg-white dark:bg-[#181228] px-3 py-1 text-micro font-bold text-lav-900 dark:text-lav-200 shadow-xs">
            Balance {formatNaira(balance)}
          </span>
        </div>

        <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">
          Top up instantly using local bank transfers, debit cards, USSD, or Apple Pay.
        </p>

        {storageState === "unavailable" && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-sm font-medium text-rose-700 dark:text-rose-300"
          >
            Payment recovery storage is unavailable or unreadable. Enable browser storage or contact support before starting a new payment.
          </p>
        )}

        {pending.length > 0 && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-950/40 p-3 text-meta leading-relaxed text-amber-900 dark:text-amber-200"
          >
            <p>A previous payment needs attention. Check its reference before paying again; clearing a reference does not cancel a payment.</p>
            <ul className="mt-2 grid gap-2">
              {pending.map((entry) => (
                <li key={entry.reference} className="break-all">
                  <strong>
                    {formatNaira(entry.amount)} · {entry.reference}
                  </strong>
                  <br />
                  <Link
                    className="font-semibold underline"
                    href={`/dashboard/wallet?topup=return&reference=${encodeURIComponent(entry.reference)}`}
                  >
                    Check payment status
                  </Link>
                  <button
                    type="button"
                    className="ml-3 font-semibold underline"
                    onClick={() => clearAfterReview(entry.reference)}
                  >
                    Clear after reconciliation
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={storageState !== "ready" || pending.length > 0}
          className="btn btn-primary mt-4 w-full !whitespace-normal !py-3.5 !leading-snug disabled:opacity-50 font-bold shadow-sm"
        >
          Review a top-up
        </button>

        <p className="mt-3 flex items-center justify-center gap-1.5 text-micro font-medium text-ink-3">
          🔒 Powered by Paystack · ⚡ Instant automated credit after payment
        </p>
      </section>

      {open && <PaystackTopUpFlow balance={balance} userId={userId} testMode={testMode} onClose={() => setOpen(false)} />}
    </>
  );
}
