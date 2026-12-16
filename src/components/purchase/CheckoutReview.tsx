import Link from "next/link";
import type { ReactNode } from "react";

const money = (value: number) => `₦${value.toLocaleString("en-NG")}`;

/** A page-load estimate only. The server rechecks funds and prices at purchase. */
export function WalletSummary({ amount, balance }: { amount: number; balance?: number | null }) {
  if (balance == null || !Number.isFinite(balance)) return null;
  const remaining = balance - amount;
  return (
    <div className="space-y-2 border-t border-line pt-3 text-meta text-ink-2">
      <p className="flex flex-wrap justify-between gap-2">Available at page load <strong>{money(balance)}</strong></p>
      {remaining < 0 ? (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-amber-900">
          You need {money(-remaining)} more in your wallet. <Link href="/dashboard/wallet" prefetch={false} className="font-semibold underline">Top up</Link>
        </p>
      ) : <p className="flex flex-wrap justify-between gap-2">Estimated balance after payment <strong>{money(remaining)}</strong></p>}
    </div>
  );
}

export function CheckoutReview({ summary, amount, balance, busy, onConfirm, children }: {
  summary: string; amount: number; balance?: number; busy: boolean; onConfirm: () => void; children: ReactNode;
}) {
  return (
    <section aria-label="Review order" className="space-y-3 rounded-2xl border border-lav-200 bg-lav-50/60 p-4 sm:p-5">
      <h2 className="text-meta font-semibold text-lav-700">Review order</h2>
      <p className="break-words font-semibold text-ink">{summary} · {money(amount)}</p>
      {children}
      <WalletSummary amount={amount} balance={balance} />
      <button type="button" disabled={busy || (balance != null && balance < amount)} onClick={onConfirm}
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
