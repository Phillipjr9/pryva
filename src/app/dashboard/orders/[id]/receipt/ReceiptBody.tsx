import { formatNaira } from "@/lib/services/catalog";
import {
  RECEIPT_DOCUMENT_TITLE,
  RECEIPT_FOOTER,
  RECEIPT_SUPPORT_LINE,
  receiptLineItems,
  receiptServiceName,
  receiptStatusLabel,
  receiptStatusNote,
  receiptStatusTone,
  type ReceiptData,
  type ReceiptLedgerAmount,
} from "@/lib/payments/receipt";
import { ShieldCheck, Receipt as ReceiptIcon, CheckCircle } from "@/components/icons";

export type { ReceiptData };

const TONE_CLASS: Record<ReturnType<typeof receiptStatusTone>, string> = {
  settled: "border-emerald-200 bg-emerald-50 text-emerald-900",
  pending: "border-amber-200 bg-amber-50 text-amber-900",
  reversed: "border-line bg-cream-2 text-ink-2",
  closed: "border-line bg-cream-2 text-ink-2",
};

const TONE_DOT: Record<ReturnType<typeof receiptStatusTone>, string> = {
  settled: "bg-emerald-500",
  pending: "bg-amber-500",
  reversed: "bg-ink-3",
  closed: "bg-ink-3",
};

function ledgerAmount(value: ReceiptLedgerAmount) {
  return value.state === "recorded"
    ? formatNaira(value.amount)
    : value.state === "ambiguous"
      ? "Needs review"
      : "Not recorded";
}

function Meta({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-micro font-bold uppercase tracking-[0.12em] text-ink-3">{label}</dt>
      <dd
        className={`mt-1 text-[0.875rem] font-semibold leading-snug text-ink ${
          mono ? "font-mono tabular-nums break-all" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export function ReceiptBody({ receipt }: { receipt: ReceiptData }) {
  const tone = receiptStatusTone(receipt.status);
  const statusLabel = receiptStatusLabel(receipt.status);
  const amountLabel = formatNaira(receipt.amount);
  const items = receiptLineItems(receipt, amountLabel);
  const refunded = receipt.refundedAt ?? null;
  const statusNote = receiptStatusNote(receipt.status, refunded);
  const payment = receipt.wallet;
  const isSettled = payment.charge.state === "recorded" && !payment.needsReview;
  const documentTitle = isSettled ? RECEIPT_DOCUMENT_TITLE : "Order record";
  const paymentMethod =
    payment.charge.state === "recorded"
      ? "Wallet balance"
      : payment.charge.state === "ambiguous"
        ? "Needs review"
        : "No wallet charge recorded";
  const showRefund = payment.refund.state !== "not-recorded" || receipt.status === "refunded";

  return (
    <article
      className="print-document mx-auto w-full max-w-[760px] overflow-hidden rounded-[1.75rem] border border-line bg-white shadow-[0_4px_24px_-6px_rgba(79,59,131,0.08)] print:max-w-none print:rounded-none print:border-none print:shadow-none"
      aria-labelledby="receipt-title"
    >
      {/* Letterhead */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line bg-gradient-to-br from-lav-50/40 via-white to-cream/30 px-6 py-6 sm:px-8 sm:py-7 print:bg-white print:p-0 print:border-b-2">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="grid size-11 place-items-center rounded-2xl bg-lav-700 text-white shadow-xs print:hidden">
            <ReceiptIcon width={22} height={22} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-[1.125rem] font-bold leading-tight tracking-tight text-ink sm:text-[1.25rem]">
                PryvaLogs
              </p>
              <span className="hidden items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-micro font-bold text-emerald-800 sm:inline-flex print:hidden">
                <CheckCircle width={10} height={10} aria-hidden="true" />
                <span>Verified Commerce</span>
              </span>
            </div>
            <p className="mt-0.5 text-meta font-medium leading-tight text-ink-3">pryvalogs.com</p>
          </div>
        </div>

        <div className="w-full border-t border-line pt-3 text-left sm:w-auto sm:border-0 sm:pt-0 sm:text-right print:border-0 print:pt-0">
          <h1
            id="receipt-title"
            className="text-micro font-bold uppercase tracking-[0.16em] text-lav-800"
          >
            {documentTitle}
          </h1>
          <p className="mt-1 font-mono text-[1rem] font-bold tabular-nums text-ink">
            {receipt.reference}
          </p>
          <p className="mt-1 text-meta text-ink-3 [text-wrap:pretty]">{receipt.createdAt}</p>
        </div>
      </header>

      {/* Identify customer and payment method */}
      <section className="grid gap-4 border-b border-line bg-[#fffdfa] px-6 py-5 sm:grid-cols-2 sm:px-8 print:bg-white">
        <div className="min-w-0">
          <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-3">Customer</p>
          <p className="mt-1 break-words text-[0.9375rem] font-bold leading-snug text-ink">
            {receipt.customerName}
          </p>
          <p className="break-words text-meta leading-snug text-ink-2">{receipt.customerEmail}</p>
        </div>
        <div className="min-w-0 sm:text-right">
          <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-3">Payment method</p>
          <p className="mt-1 text-[0.9375rem] font-bold leading-snug text-ink">{paymentMethod}</p>
          <p className="text-meta font-medium leading-snug text-ink-2">Amounts in Nigerian Naira (NGN)</p>
        </div>
      </section>

      {/* Charge breakdown table */}
      <section className="px-6 py-6 sm:px-8" aria-labelledby="receipt-charge">
        <h2 id="receipt-charge" className="sr-only">
          Order amount and wallet activity
        </h2>
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Order amount and recorded wallet activity</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="pb-3 text-micro font-bold uppercase tracking-[0.14em] text-ink-3">
                  Description
                </th>
                <th scope="col" className="pb-3 text-right text-micro font-bold uppercase tracking-[0.14em] text-ink-3">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.description} className="align-top border-b border-line/60">
                  <td className="py-4 pr-4">
                    <p className="text-[0.9375rem] font-bold leading-snug text-ink">{item.description}</p>
                    {item.detail ? (
                      <p className="mt-1.5 max-w-[50ch] break-words text-meta leading-relaxed text-ink-2">
                        {item.detail}
                      </p>
                    ) : null}
                  </td>
                  <td className="w-[1%] whitespace-nowrap py-4 text-right text-[0.9375rem] font-bold tabular-nums text-ink">
                    {item.amountLabel}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="print-keep border-t border-ink/20">
                <th scope="row" className="py-3.5 pr-4 text-left text-[0.9375rem] font-bold text-ink">
                  Order total
                </th>
                <td className="py-3.5 text-right text-[1.125rem] font-bold tabular-nums text-ink">
                  {amountLabel}
                </td>
              </tr>
              <tr className="print-keep border-t border-line">
                <th scope="row" className="py-2.5 pr-4 text-left text-meta font-semibold text-ink-2">
                  Recorded wallet charge
                </th>
                <td className="py-2.5 text-right text-meta font-bold tabular-nums text-ink">
                  {ledgerAmount(payment.charge)}
                </td>
              </tr>
              {showRefund && (
                <tr className="print-keep border-t border-line">
                  <th scope="row" className="py-2.5 pr-4 text-left text-meta font-semibold text-ink-2">
                    Recorded wallet refund
                  </th>
                  <td className="py-2.5 text-right text-meta font-bold tabular-nums text-ink">
                    {ledgerAmount(payment.refund)}
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>

        {/* Order Settlement Status */}
        <div className="print-keep mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-cream/40 px-4 py-3.5 print:bg-white print:border">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-meta font-bold ${TONE_CLASS[tone]}`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[tone]}`} />
            {statusLabel}
          </span>
          {statusNote ? (
            <span className="min-w-0 text-meta font-medium leading-relaxed text-ink-2">{statusNote}</span>
          ) : null}
        </div>

        {payment.needsReview && (
          <p
            role="note"
            className="print-keep mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-meta leading-relaxed text-amber-900 print:bg-white"
          >
            The order and wallet records need review. Contact support and quote the reference before relying on this document as proof of payment.
          </p>
        )}
      </section>

      {/* Document metadata summary */}
      <section className="border-t border-line bg-[#fffdfa] px-6 py-5 sm:px-8 print:bg-white">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-4 min-[380px]:grid-cols-2 sm:grid-cols-4">
          <Meta label="Reference" value={receipt.reference} mono />
          <Meta label="Date issued" value={receipt.createdAt} />
          {receipt.service ? <Meta label="Service" value={receiptServiceName(receipt.service)} /> : null}
          <Meta label="Region" value={receipt.region} />
        </dl>
      </section>

      {/* Official Footnote & Support Line */}
      <footer className="border-t border-line px-6 py-6 sm:px-8">
        <div className="flex items-start gap-2.5">
          <ShieldCheck width={18} height={18} className="mt-0.5 shrink-0 text-lav-700 print:hidden" aria-hidden="true" />
          <div className="min-w-0">
            <p className="max-w-[64ch] text-micro leading-relaxed text-ink-2">{RECEIPT_FOOTER}</p>
            <p className="mt-2 max-w-[64ch] text-micro leading-relaxed text-ink-3">{RECEIPT_SUPPORT_LINE}</p>
            {receipt.generatedAt ? (
              <p className="mt-3 font-mono text-micro text-ink-3">
                Generated {receipt.generatedAt} · {receipt.reference}
              </p>
            ) : null}
          </div>
        </div>
      </footer>
    </article>
  );
}
