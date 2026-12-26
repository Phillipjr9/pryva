"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/services/catalog";
import {
  customerWalletDescription,
  walletEntryDirection,
  walletEntrySign,
} from "@/lib/payments/wallet-activity";
import {
  ArrowUpRight,
  Receipt,
  Refresh,
  ShoppingCart,
  Wallet,
} from "@/components/icons";
import {
  TransactionDetailsModal,
  type TransactionDetails,
} from "./TransactionDetailsModal";

export interface DashboardOrder {
  id: string | number;
  productName: string;
  planLabel: string;
  reference: string;
  amount: number;
  status: string;
  createdAt: Date | string;
  service: string;
  refundedAt: Date | string | null;
  duration?: string | number | null;
  expiresAt?: Date | string | null;
  hasOtp?: boolean;
}

export interface DashboardTransaction {
  id: string | number;
  userId?: string;
  orderId?: string | null;
  type: string;
  amount: number;
  balanceAfter: number;
  description: string;
  reference: string;
  createdAt: Date | string;
}

interface RecentActivityFeedProps {
  orders: DashboardOrder[];
  transactions: DashboardTransaction[];
}

type TabKey = "all" | "orders" | "wallet";

function statusStyle(status: string) {
  switch (status.toLowerCase()) {
    case "active":
      return "bg-emerald-50 text-emerald-700 border border-emerald-200/60";
    case "delivered":
      return "bg-lav-50 text-lav-700 border border-lav-200/60";
    case "refunded":
      return "bg-amber-50 text-amber-700 border border-amber-200/60";
    case "review":
      return "bg-amber-50 text-amber-800 border border-amber-200/60";
    case "processing":
    case "pending":
      return "bg-sky-50 text-sky-700 border border-sky-200/60";
    case "failed":
    case "cancelled":
    case "rejected":
      return "bg-rose-50 text-rose-700 border border-rose-200/60";
    default:
      return "bg-lav-50 text-lav-700 border border-lav-200/60";
  }
}

export function formatOrderTitle(productName: string, planLabel?: string | null): string {
  const cleanProduct = (productName ?? "").trim();
  const cleanPlan = (planLabel ?? "").trim();
  if (!cleanPlan || cleanProduct === cleanPlan) return cleanProduct;

  const rawSegments = `${cleanProduct} · ${cleanPlan}`
    .split(/\s*·\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const extractKeyTokens = (str: string) =>
    str
      .toLowerCase()
      .replace(/([0-9]+)([a-z]+)/g, "$1 $2")
      .replace(/([a-z]+)([0-9]+)/g, "$1 $2")
      .replace(/[^a-z0-9]/g, " ")
      .split(/\s+/)
      .filter((w) => w && !["of", "the", "for", "and", "a", "an", "data"].includes(w));

  const segments: string[] = [];
  for (const seg of rawSegments) {
    const normalized = seg.toLowerCase().trim();
    const segTokens = extractKeyTokens(seg);

    const isDuplicate = segments.some((existing) => {
      const exNormalized = existing.toLowerCase().trim();
      if (
        exNormalized === normalized ||
        exNormalized.split(/\s*-\s*/).some((sub) => sub.trim() === normalized) ||
        normalized.split(/\s*-\s*/).some((sub) => sub.trim() === exNormalized) ||
        exNormalized.includes(normalized) ||
        normalized.includes(exNormalized)
      ) {
        return true;
      }
      const exTokens = new Set(extractKeyTokens(existing));
      if (segTokens.length >= 2 && segTokens.every((t) => exTokens.has(t))) {
        return true;
      }
      return false;
    });

    if (!isDuplicate) {
      segments.push(seg);
    }
  }

  return segments.join(" · ") || cleanProduct;
}

function formatDate(dateValue: Date | string): string {
  const d = typeof dateValue === "string" ? new Date(dateValue) : dateValue;
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
  });
}

interface UnifiedActivityItem {
  id: string;
  kind: "order" | "transaction";
  title: string;
  subtitle: string;
  amount: number;
  amountFormatted: string;
  direction: "in" | "out" | "neutral" | "unknown";
  sign: "+" | "-" | "" | string;
  statusLabel?: string;
  statusClass?: string;
  href: string;
  timestamp: number;
  actionNote?: string | null;
  iconKind: "order" | "topup" | "refund" | "withdrawal" | "transaction";
  rawTransaction?: DashboardTransaction;
}

export function RecentActivityFeed({ orders, transactions }: RecentActivityFeedProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [selectedTx, setSelectedTx] = useState<TransactionDetails | null>(null);
  const tabListId = useId();

  // Map orders into feed items
  const orderItems = useMemo<UnifiedActivityItem[]>(() => {
    return orders.map((order) => {
      const orderId = String(order.id);
      const isDeliveredAccountOrEsim =
        !order.refundedAt &&
        order.status === "delivered" &&
        (order.service === "accounts" || order.service === "esim");

      const actionNote = isDeliveredAccountOrEsim
        ? order.service === "accounts"
          ? "View delivery details"
          : "Installation details"
        : null;

      const displayStatus =
        order.service === "numbers" && order.status === "review"
          ? "Awaiting confirmation"
          : order.status === "review"
            ? "Under review"
            : order.status;

      return {
        id: `order-${orderId}`,
        kind: "order" as const,
        title: formatOrderTitle(order.productName, order.planLabel),
        subtitle: `${order.reference} · ${formatDate(order.createdAt)}`,
        amount: order.amount,
        amountFormatted: formatNaira(order.amount),
        direction: "out" as const,
        sign: "-" as const,
        statusLabel: displayStatus,
        statusClass: statusStyle(order.status),
        href: `/dashboard/orders/${encodeURIComponent(orderId)}`,
        timestamp: new Date(order.createdAt).getTime(),
        actionNote,
        iconKind: "order" as const,
      };
    });
  }, [orders]);

  // Map transactions into feed items
  const txItems = useMemo<UnifiedActivityItem[]>(() => {
    return transactions.map((tx) => {
      const txId = String(tx.id);
      const direction = walletEntryDirection(tx.type);
      const sign = walletEntrySign(tx.type);
      const title = customerWalletDescription(tx.description);
      const subtitle = `${tx.reference} · Bal. ${formatNaira(tx.balanceAfter)} · ${formatDate(tx.createdAt)}`;

      let iconKind: UnifiedActivityItem["iconKind"] = "transaction";
      let statusLabel = "Debit";
      let statusClass = "bg-lav-50 text-lav-700 border border-lav-200/60";

      if (tx.type === "deposit") {
        iconKind = "topup";
        statusLabel = "Top-up";
        statusClass = "bg-emerald-50 text-emerald-700 border border-emerald-200/60";
      } else if (tx.type === "refund") {
        iconKind = "refund";
        statusLabel = "Refund";
        statusClass = "bg-amber-50 text-amber-700 border border-amber-200/60";
      } else if (tx.type === "withdrawal") {
        iconKind = "withdrawal";
        statusLabel = "Payout";
        statusClass = "bg-sky-50 text-sky-700 border border-sky-200/60";
      } else if (direction === "in") {
        statusLabel = "Credit";
        statusClass = "bg-emerald-50 text-emerald-700 border border-emerald-200/60";
      }

      return {
        id: `tx-${txId}`,
        kind: "transaction" as const,
        title,
        subtitle,
        amount: tx.amount,
        amountFormatted: formatNaira(tx.amount),
        direction,
        sign,
        statusLabel,
        statusClass,
        href: "/dashboard/wallet",
        timestamp: new Date(tx.createdAt).getTime(),
        actionNote: null,
        iconKind,
        rawTransaction: tx,
      };
    });
  }, [transactions]);

  // Merged interleaved feed for the "All" tab:
  // Combines orders and non-redundant wallet transactions (deposits, refunds, payouts, etc.)
  // and sorts them chronologically.
  const allItems = useMemo<UnifiedActivityItem[]>(() => {
    // When an order and its raw purchase transaction both exist with the same reference,
    // we keep the richer order item in the combined feed.
    const orderReferences = new Set(orders.map((o) => o.reference));
    const nonRedundantTxs = txItems.filter(
      (tx) => !orderReferences.has(tx.subtitle.split(" · ")[0]) || tx.iconKind === "refund",
    );

    return [...orderItems, ...nonRedundantTxs].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
  }, [orderItems, txItems, orders]);

  const displayedItems =
    activeTab === "all"
      ? allItems.slice(0, 8)
      : activeTab === "orders"
        ? orderItems
        : txItems;

  return (
    <section
      aria-label="Recent activity and orders"
      className="rounded-[1.75rem] border border-lav-200/80 dark:border-line bg-gradient-to-b from-white via-[#fffdfa] to-lav-50/20 dark:from-[#140f22] dark:via-[#140f22] dark:to-lav-950/20 p-4 shadow-[0_4px_24px_-6px_rgba(79,59,131,0.06)] sm:p-5"
    >
      {/* Header with Title and Global Shortcuts */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[0.9375rem] font-bold text-ink sm:text-base">
            Recent activity
          </h2>
          <p className="mt-0.5 text-meta text-ink-3">
            Your latest orders, deposits, and wallet transactions
          </p>
        </div>

        <div className="flex items-center gap-3 text-meta font-bold text-lav-700">
          <Link
            prefetch={false}
            href="/dashboard/orders"
            className="tap hover:text-lav-800 hover:underline"
          >
            All orders →
          </Link>
          <span className="text-line" aria-hidden="true">
            ·
          </span>
          <Link
            prefetch={false}
            href="/dashboard/wallet"
            className="tap hover:text-lav-800 hover:underline"
          >
            Statement →
          </Link>
        </div>
      </div>

      {/* Segmented Filter Tabs */}
      <div
        role="tablist"
        aria-label="Activity filter"
        className="mt-3.5 inline-flex items-center rounded-xl bg-cream/70 dark:bg-lav-50/40 p-1 border border-lav-200/60 dark:border-line"
      >
        <button
          type="button"
          role="tab"
          id={`${tabListId}-tab-all`}
          aria-selected={activeTab === "all"}
          aria-controls={`${tabListId}-panel`}
          onClick={() => setActiveTab("all")}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
            activeTab === "all"
              ? "bg-white dark:bg-[#1c152e] text-lav-800 dark:text-lav-200 shadow-xs border border-lav-200/80 dark:border-lav-500/30"
              : "text-ink-2 hover:text-ink hover:bg-white/50 dark:hover:bg-lav-100/30"
          }`}
        >
          <span>All</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
              activeTab === "all" ? "bg-lav-100 dark:bg-lav-800/60 text-lav-800 dark:text-lav-200" : "bg-cream dark:bg-lav-100/30 text-ink-3"
            }`}
          >
            {allItems.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          id={`${tabListId}-tab-orders`}
          aria-selected={activeTab === "orders"}
          aria-controls={`${tabListId}-panel`}
          onClick={() => setActiveTab("orders")}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
            activeTab === "orders"
              ? "bg-white dark:bg-[#1c152e] text-lav-800 dark:text-lav-200 shadow-xs border border-lav-200/80 dark:border-lav-500/30"
              : "text-ink-2 hover:text-ink hover:bg-white/50 dark:hover:bg-lav-100/30"
          }`}
        >
          <ShoppingCart width={13} height={13} aria-hidden="true" />
          <span>Orders</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
              activeTab === "orders" ? "bg-lav-100 dark:bg-lav-800/60 text-lav-800 dark:text-lav-200" : "bg-cream dark:bg-lav-100/30 text-ink-3"
            }`}
          >
            {orderItems.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          id={`${tabListId}-tab-wallet`}
          aria-selected={activeTab === "wallet"}
          aria-controls={`${tabListId}-panel`}
          onClick={() => setActiveTab("wallet")}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
            activeTab === "wallet"
              ? "bg-white dark:bg-[#1c152e] text-lav-800 dark:text-lav-200 shadow-xs border border-lav-200/80 dark:border-lav-500/30"
              : "text-ink-2 hover:text-ink hover:bg-white/50 dark:hover:bg-lav-100/30"
          }`}
        >
          <Wallet width={13} height={13} aria-hidden="true" />
          <span>Wallet</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
              activeTab === "wallet" ? "bg-lav-100 dark:bg-lav-800/60 text-lav-800 dark:text-lav-200" : "bg-cream dark:bg-lav-100/30 text-ink-3"
            }`}
          >
            {txItems.length}
          </span>
        </button>
      </div>

      {/* Activity List Container */}
      <div
        id={`${tabListId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabListId}-tab-${activeTab}`}
        className="mt-2.5"
      >
        {displayedItems.length === 0 ? (
          <div className="mt-2 rounded-2xl border border-dashed border-lav-200 bg-cream/40 px-4 py-8 text-center text-[0.8125rem] text-ink-3">
            <p className="font-medium text-ink-2">
              {activeTab === "orders"
                ? "No orders placed yet."
                : activeTab === "wallet"
                  ? "No wallet transactions recorded yet."
                  : "No activity recorded yet."}
            </p>
            <p className="mt-1">
              <Link
                prefetch={false}
                href="/dashboard/services"
                className="font-bold text-lav-700 underline underline-offset-2 hover:text-lav-800"
              >
                Explore services in the marketplace →
              </Link>
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line/70">
            {displayedItems.map((item) => {
              const isCredit = item.direction === "in";
              const isOrder = item.kind === "order";

              const innerContent = (
                <>
                  {/* Left: Icon + Description */}
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      className={`grid size-9 shrink-0 place-items-center rounded-xl border ${
                        item.iconKind === "topup"
                          ? "border-emerald-200/80 bg-emerald-50 text-emerald-700"
                          : item.iconKind === "refund"
                            ? "border-amber-200/80 bg-amber-50 text-amber-700"
                            : item.iconKind === "withdrawal"
                              ? "border-sky-200/80 bg-sky-50 text-sky-700"
                              : "border-lav-200/80 bg-lav-50 text-lav-700"
                      }`}
                      aria-hidden="true"
                    >
                      {item.iconKind === "topup" ? (
                        <Wallet width={16} height={16} />
                      ) : item.iconKind === "refund" ? (
                        <Refresh width={16} height={16} />
                      ) : item.iconKind === "withdrawal" ? (
                        <ArrowUpRight width={16} height={16} />
                      ) : isOrder ? (
                        <ShoppingCart width={16} height={16} />
                      ) : (
                        <Receipt width={16} height={16} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.8125rem] font-semibold text-ink group-hover:text-lav-800 sm:text-sm">
                        {item.title}
                      </p>
                      <p className="truncate text-meta text-ink-3">
                        {item.actionNote && (
                          <span className="font-semibold text-lav-700">
                            {item.actionNote} ·{" "}
                          </span>
                        )}
                        {item.subtitle}
                      </p>
                    </div>
                  </div>

                  {/* Right: Amount & Status Badge */}
                  <div className="flex shrink-0 items-center gap-2 text-right sm:gap-2.5">
                    <span
                      className={`text-[0.8125rem] font-bold tabular-nums sm:text-sm ${
                        isCredit ? "text-emerald-600" : "text-ink"
                      }`}
                    >
                      {isCredit && item.sign ? item.sign : ""}
                      {item.amountFormatted}
                    </span>

                    {item.statusLabel && (
                      <span
                        className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-semibold capitalize ${
                          item.statusClass ?? "bg-lav-50 text-lav-700"
                        }`}
                      >
                        {item.statusLabel}
                      </span>
                    )}
                  </div>
                </>
              );

              if (isOrder) {
                return (
                  <Link
                    prefetch={false}
                    key={item.id}
                    href={item.href}
                    className="group -mx-2 flex items-center justify-between gap-3 rounded-xl px-2.5 py-3 transition-colors hover:bg-lav-50/50 dark:hover:bg-lav-50/20"
                  >
                    {innerContent}
                  </Link>
                );
              }

              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => {
                    if (item.rawTransaction) {
                      setSelectedTx({
                        id: item.rawTransaction.id,
                        userId: item.rawTransaction.userId,
                        orderId: item.rawTransaction.orderId,
                        type: item.rawTransaction.type,
                        amount: item.rawTransaction.amount,
                        balanceAfter: item.rawTransaction.balanceAfter,
                        description: item.rawTransaction.description,
                        reference: item.rawTransaction.reference,
                        createdAt: item.rawTransaction.createdAt,
                        direction: item.direction,
                      });
                    }
                  }}
                  className="group -mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-xl px-2.5 py-3 text-left transition-colors hover:bg-lav-50/50 dark:hover:bg-lav-50/20 cursor-pointer focus-visible:outline-2 focus-visible:outline-lav-600 focus-visible:outline-offset-1"
                  aria-haspopup="dialog"
                >
                  {innerContent}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Transaction Details Modal */}
      <TransactionDetailsModal
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
      />
    </section>
  );
}
