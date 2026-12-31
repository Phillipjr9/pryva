"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/services/catalog";
import {
  customerWalletDescription,
  walletEntryDirection,
  walletEntrySign,
} from "@/lib/payments/wallet-activity";
import {
  ArrowUpRight,
  Check,
  Receipt,
  Refresh,
  ShoppingCart,
  Wallet,
} from "@/components/icons";

export interface TransactionDetails {
  id: string | number;
  userId?: string;
  type: string;
  amount: number;
  balanceAfter: number;
  description: string;
  reference: string;
  createdAt: Date | string;
  orderId?: string | null;
  direction?: "in" | "out" | "neutral" | "unknown";
}

export interface TransactionDetailsModalProps {
  transaction: TransactionDetails | null;
  onClose: () => void;
}

export function TransactionDetailsModal({
  transaction,
  onClose,
}: TransactionDetailsModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!transaction) return;

    const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (!focusable.length) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = originalOverflow;
      previousActive?.focus();
    };
  }, [transaction, onClose]);

  if (!transaction) return null;

  const direction = transaction.direction ?? walletEntryDirection(transaction.type);
  const sign = walletEntrySign(transaction.type);
  const isCredit = direction === "in";
  const cleanDescription = customerWalletDescription(transaction.description);

  const formattedDate = new Date(transaction.createdAt).toLocaleString("en-NG", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const estimatedBalanceBefore = isCredit
    ? Math.max(0, transaction.balanceAfter - transaction.amount)
    : transaction.balanceAfter + transaction.amount;

  function copyReference() {
    if (!transaction) return;
    navigator.clipboard?.writeText(transaction.reference).then(() => {
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    });
  }

  function copyTxId() {
    if (!transaction) return;
    navigator.clipboard?.writeText(String(transaction.id)).then(() => {
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    });
  }

  let typeLabel = "Debit";
  let typeBadgeClass = "border-lav-200/80 bg-lav-50 text-lav-800";
  let iconComponent = <Receipt width={20} height={20} />;

  if (transaction.type === "deposit") {
    typeLabel = "Wallet Top-up";
    typeBadgeClass = "border-emerald-200/80 bg-emerald-50 text-emerald-800";
    iconComponent = <Wallet width={20} height={20} />;
  } else if (transaction.type === "refund") {
    typeLabel = "Wallet Refund";
    typeBadgeClass = "border-amber-200/80 bg-amber-50 text-amber-800";
    iconComponent = <Refresh width={20} height={20} />;
  } else if (transaction.type === "withdrawal") {
    typeLabel = "Bank Payout";
    typeBadgeClass = "border-sky-200/80 bg-sky-50 text-sky-800";
    iconComponent = <ArrowUpRight width={20} height={20} />;
  } else if (transaction.type === "purchase" || transaction.type === "debit") {
    typeLabel = "Service Purchase";
    typeBadgeClass = "border-lav-200/80 bg-lav-50 text-lav-800";
    iconComponent = <ShoppingCart width={20} height={20} />;
  } else if (isCredit) {
    typeLabel = "Wallet Credit";
    typeBadgeClass = "border-emerald-200/80 bg-emerald-50 text-emerald-800";
    iconComponent = <Wallet width={20} height={20} />;
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs animate-in fade-in duration-200"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative w-full max-w-lg rounded-[1.75rem] border border-lav-200/90 dark:border-line bg-white dark:bg-[#140f22] p-5 sm:p-7 shadow-2xl focus:outline-none max-h-[92dvh] overflow-y-auto"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line/70 pb-4">
          <div className="flex items-center gap-3">
            <span
              className={`grid size-11 shrink-0 place-items-center rounded-2xl border ${
                isCredit
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-lav-200 bg-lav-50 text-lav-700"
              }`}
              aria-hidden="true"
            >
              {iconComponent}
            </span>
            <div>
              <h2 id={titleId} className="text-base sm:text-lg font-bold text-ink">
                Transaction details
              </h2>
              <p className="text-micro font-medium text-ink-3">
                {formattedDate}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction details"
            className="tap-row rounded-full p-2 text-ink-3 hover:bg-lav-50 hover:text-ink transition-colors"
          >
            <span aria-hidden="true" className="text-xl font-bold leading-none">
              ×
            </span>
          </button>
        </div>

        {/* Hero Amount Display */}
        <div className="my-5 rounded-2xl border border-lav-100 dark:border-line bg-gradient-to-b from-lav-50/40 via-white to-lav-50/20 dark:from-lav-100/40 dark:via-[#181228] dark:to-lav-100/20 p-4 sm:p-5 text-center">
          <span className="text-micro font-bold uppercase tracking-[0.14em] text-ink-3">
            Transaction amount
          </span>
          <p
            className={`mt-1.5 text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight ${
              isCredit ? "text-emerald-600 dark:text-emerald-400" : "text-ink"
            }`}
          >
            {isCredit && sign ? sign : ""}
            {formatNaira(transaction.amount)}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-micro font-semibold ${typeBadgeClass}`}
            >
              {typeLabel}
            </span>
            <span className="inline-flex items-center rounded-full border border-emerald-200/80 bg-emerald-50 text-emerald-800 px-2.5 py-0.5 text-micro font-semibold">
              Settled
            </span>
          </div>
        </div>

        {/* Breakdown Items List */}
        <div className="space-y-3 text-[0.8125rem]">
          <div className="rounded-xl border border-line bg-cream/40 dark:bg-lav-50/40 p-3.5 space-y-2.5">
            <div>
              <span className="text-micro font-bold uppercase tracking-[0.1em] text-ink-3">
                Description
              </span>
              <p className="mt-0.5 font-semibold text-ink leading-relaxed">
                {cleanDescription}
              </p>
            </div>

            <div className="pt-2 border-t border-line/60 flex items-center justify-between gap-2">
              <div>
                <span className="text-micro font-bold uppercase tracking-[0.1em] text-ink-3">
                  Reference
                </span>
                <p className="mt-0.5 font-mono font-medium text-ink">
                  {transaction.reference}
                </p>
              </div>
              <button
                type="button"
                onClick={copyReference}
                className="tap-row inline-flex items-center gap-1 rounded-lg border border-lav-200 dark:border-line bg-white dark:bg-[#181228] px-2.5 py-1 text-micro font-semibold text-lav-700 dark:text-lav-300 hover:border-lav-300 hover:bg-lav-50 transition-colors"
              >
                {copiedRef ? (
                  <>
                    <Check width={12} height={12} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <span>Copy ref</span>
                )}
              </button>
            </div>
          </div>

          {/* Ledger Impact Details */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-line bg-cream/30 dark:bg-lav-50/30 p-3">
              <span className="text-micro font-bold uppercase tracking-[0.1em] text-ink-3">
                Estimated before
              </span>
              <p className="mt-1 font-semibold text-ink tabular-nums">
                {formatNaira(estimatedBalanceBefore)}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-cream/30 dark:bg-lav-50/30 p-3">
              <span className="text-micro font-bold uppercase tracking-[0.1em] text-ink-3">
                Balance after
              </span>
              <p className="mt-1 font-semibold text-ink tabular-nums">
                {formatNaira(transaction.balanceAfter)}
              </p>
            </div>
          </div>

          {/* Metadata ID & Timestamps */}
          <div className="rounded-xl border border-line bg-white dark:bg-[#181228] p-3 space-y-1.5 text-micro text-ink-3">
            <div className="flex items-center justify-between gap-2">
              <span>Transaction ID:</span>
              <div className="flex items-center gap-1.5 font-mono">
                <span className="truncate max-w-[140px] sm:max-w-[200px]">
                  {String(transaction.id)}
                </span>
                <button
                  type="button"
                  onClick={copyTxId}
                  className="tap text-lav-700 dark:text-lav-300 hover:underline font-semibold"
                >
                  {copiedId ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Recorded:</span>
              <span>{formattedDate}</span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-line/70 pt-4">
          {transaction.orderId ? (
            <Link
              href={`/dashboard/orders/${encodeURIComponent(transaction.orderId)}`}
              className="btn btn-primary !py-2.5 !text-xs font-semibold justify-center"
            >
              View order details →
            </Link>
          ) : (
            <Link
              href="/dashboard/support"
              className="text-micro font-semibold text-lav-700 dark:text-lav-300 hover:underline text-center sm:text-left"
            >
              Need help with this transaction?
            </Link>
          )}

          <button
            type="button"
            onClick={onClose}
            className="btn border border-line bg-white dark:bg-[#181228] hover:bg-cream/60 dark:hover:bg-lav-50/40 !py-2.5 !text-xs font-semibold text-ink justify-center"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
