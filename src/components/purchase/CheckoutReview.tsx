import { startCheckoutReturn, type Selection } from "@/lib/payments/checkout-return";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

const money = (value: number) => `₦${value.toLocaleString("en-NG")}`;

/** A page-load estimate only. The server rechecks funds and prices at purchase. */
type Resume = { userId: string; path?: string; selection?: Selection };

export function WalletSummary({ amount, balance, resume }: { resume?: Resume; amount: number; balance?: number | null }) {
  if (!Number.isFinite(amount)) return null;
  if (balance == null || !Number.isFinite(balance)) return <p className="text-meta text-ink-2">Wallet balance unavailable. Funds are checked at payment.</p>;
  const remaining = Math.round((balance - amount) * 100) / 100;
  return (
    <div className="space-y-2 border-t border-line pt-3 text-meta text-ink-2">
      <p className="flex flex-wrap justify-between gap-2">Wallet balance at page load <strong>{money(balance)}</strong></p>
      {remaining < 0 ? (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-amber-900">
          You need {money(-remaining)} more in your wallet. <Link href={resume ? "/dashboard/wallet#fund-order" : "/dashboard/wallet"} onClick={() => {
            if (resume) startCheckoutReturn(resume.userId, resume.path ?? window.location.pathname + window.location.search, Math.ceil(-remaining), resume.selection);
          }} prefetch={false} className="font-semibold underline">Top up</Link>
        </p>
      ) : <p className="flex flex-wrap justify-between gap-2">Estimated balance after payment <strong>{money(remaining)}</strong></p>}
    </div>
  );
}

export function CheckoutReview({ summary, resume, expiresAt, amount, balance, busy, onConfirm, children }: {
  summary: string; resume?: Resume; expiresAt: string; amount: number; balance?: number; busy: boolean; onConfirm: () => void; children: ReactNode;
}) {
  const deadline = Date.parse(expiresAt);
  const [expiredQuote, setExpiredQuote] = useState<string | null>(null);
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) setExpiredQuote(expiresAt);
      else timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    }
    check();
    return () => clearTimeout(timer);
  }, [deadline, expiresAt]);
  const expired = !Number.isFinite(deadline) || expiredQuote === expiresAt;
  if (!Number.isFinite(amount) || amount <= 0) return <p role="alert">Invalid price. Request a new quote.</p>;
  return (
    <section aria-label="Review order" className="space-y-3 rounded-2xl border border-lav-200 bg-lav-50/60 p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-ink">Review order</h2>
      <p className="break-words font-semibold text-ink">{summary}</p>
      <div className="space-y-2 break-words">{children}</div>
      <div className="space-y-3 rounded-xl border border-line bg-white p-3">
        <p className="flex flex-wrap justify-between gap-2 font-semibold text-ink">Total from wallet <strong>{money(amount)}</strong></p>
        <WalletSummary resume={resume} amount={amount} balance={balance} />
      </div>
      {expired && <p role="alert" className="text-meta text-amber-900">Quote expired. Get a new price before paying.</p>}
      <button type="button" disabled={busy || expired || (balance != null && (!Number.isFinite(balance) || balance < amount))}
        onClick={() => {
          if (Date.now() >= deadline) setExpiredQuote(expiresAt);
          else onConfirm();
        }}
        className="btn btn-primary min-h-12 w-full disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? "Processing…" : `Confirm and pay ${money(amount)}`}
      </button>
    </section>
  );
}

export function CheckoutResult({ order, delivered }: {
  order: { status: string; reference: string; id: string }; delivered: string;
}) {
  const complete = order.status === "delivered";
  const refunded = order.status === "refunded";
  return (
    <div role="status" className={`space-y-2 rounded-2xl border p-4 ${complete ? "border-emerald-200 bg-emerald-50" : refunded ? "border-line bg-white" : "border-amber-200 bg-amber-50"}`}>
      <p className="font-semibold">{complete ? delivered : refunded ? "Purchase refunded" : "Delivery not yet confirmed"}</p>
      <p className="break-words text-meta text-ink-2">Reference: {order.reference}.</p>
      {!complete && !refunded && <p className="text-meta text-ink-2">Check the order for updates; do not buy again while the outcome is being checked.</p>}
      <Link href={`/dashboard/orders/${order.id}`} className="inline-block text-meta font-semibold text-lav-700 underline">View order</Link>
    </div>
  );
}
