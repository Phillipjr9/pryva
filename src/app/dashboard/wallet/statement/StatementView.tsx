"use client";

import { useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/services/catalog";
import { ArrowLeft, Printer, FileText, Download } from "@/components/icons";

export interface StatementTransaction {
  id: string | number;
  reference: string;
  type: string;
  amount: number;
  balanceAfter: number;
  description: string;
  createdAt: string;
}

export interface StatementData {
  customerName: string;
  customerEmail: string;
  currentBalance: number;
  totalCredit: number;
  totalDebit: number;
  generatedAt: string;
  transactions: StatementTransaction[];
}

export function StatementView({ statement }: { statement: StatementData }) {
  const [filter, setFilter] = useState<"all" | "credit" | "debit">("all");

  const filtered = statement.transactions.filter((tx) => {
    if (filter === "all") return true;
    if (filter === "credit") return tx.type === "credit" || tx.type === "refund" || tx.type === "deposit";
    if (filter === "debit") return tx.type === "debit" || tx.type === "withdrawal" || tx.type === "purchase";
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Top action bar (hidden on print) */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/dashboard/wallet"
          className="tap inline-flex items-center gap-1.5 text-meta font-bold text-ink-2 hover:text-lav-700"
        >
          <ArrowLeft width={16} height={16} aria-hidden="true" />
          <span>Back to wallet</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-line bg-white p-1 text-meta">
            {(["all", "credit", "debit"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-lg px-3 py-1.5 font-semibold capitalize transition-all ${
                  filter === key ? "bg-lav-100 text-lav-800 shadow-xs" : "text-ink-2 hover:text-ink"
                }`}
              >
                {key}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="tap inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2.5 text-meta font-bold text-white shadow-xs transition-all hover:bg-ink-2"
          >
            <Printer width={16} height={16} aria-hidden="true" />
            <span>Print or Save PDF</span>
          </button>
        </div>
      </div>

      {/* Official Document Sheet */}
      <div className="rounded-2xl border border-line bg-white p-6 shadow-xs sm:p-10 print:border-0 print:p-0 print:shadow-none">
        {/* Statement Header */}
        <div className="flex flex-wrap items-start justify-between gap-6 border-b border-line pb-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Account Statement</h1>
            <p className="mt-1 text-meta text-ink-3">PryvaLogs Digital Services & Wallet</p>
            <p className="text-micro text-ink-3">pryvalogs.com</p>
          </div>
          <div className="text-left sm:text-right">
            <span className="inline-flex rounded-full border border-lav-200 bg-lav-50 px-3 py-1 text-xs font-semibold text-lav-800">
              Official Statement
            </span>
            <p className="mt-2 text-micro text-ink-3">Generated on</p>
            <p className="text-meta font-semibold text-ink">{statement.generatedAt}</p>
          </div>
        </div>

        {/* Customer & Balance Summary Grid */}
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-cream/40 p-4">
            <p className="text-micro font-semibold uppercase tracking-wider text-ink-3">Account Holder</p>
            <p className="mt-1 font-bold text-ink">{statement.customerName}</p>
            <p className="text-micro text-ink-3">{statement.customerEmail}</p>
          </div>
          <div className="rounded-xl border border-line bg-cream/40 p-4">
            <p className="text-micro font-semibold uppercase tracking-wider text-ink-3">Current Balance</p>
            <p className="mt-1 text-lg font-bold text-ink">{formatNaira(statement.currentBalance)}</p>
            <p className="text-micro text-emerald-700">Available funds</p>
          </div>
          <div className="rounded-xl border border-line bg-cream/40 p-4">
            <p className="text-micro font-semibold uppercase tracking-wider text-ink-3">Total Inflow (Credits)</p>
            <p className="mt-1 text-lg font-bold text-emerald-600">+{formatNaira(statement.totalCredit)}</p>
            <p className="text-micro text-ink-3">Deposits & refunds</p>
          </div>
          <div className="rounded-xl border border-line bg-cream/40 p-4">
            <p className="text-micro font-semibold uppercase tracking-wider text-ink-3">Total Outflow (Debits)</p>
            <p className="mt-1 text-lg font-bold text-ink">−{formatNaira(statement.totalDebit)}</p>
            <p className="text-micro text-ink-3">Purchases & payouts</p>
          </div>
        </div>

        {/* Statement Table */}
        <div className="mt-8 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-micro font-semibold uppercase tracking-wider text-ink-3">
                <th className="pb-3 pr-4">Date</th>
                <th className="pb-3 pr-4">Reference</th>
                <th className="pb-3 pr-4">Description</th>
                <th className="pb-3 pr-4">Type</th>
                <th className="pb-3 pr-4 text-right">Amount</th>
                <th className="pb-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-ink-3">
                    No transactions recorded for this period.
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => {
                  const isCredit = tx.type === "credit" || tx.type === "refund" || tx.type === "deposit";
                  return (
                    <tr key={tx.id} className="text-[0.8125rem]">
                      <td className="py-3 pr-4 whitespace-nowrap text-ink-2">{tx.createdAt}</td>
                      <td className="py-3 pr-4 font-mono text-micro text-ink-3">{tx.reference}</td>
                      <td className="py-3 pr-4 font-medium text-ink">{tx.description}</td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            isCredit
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-lav-50 text-lav-700"
                          }`}
                        >
                          {tx.type}
                        </span>
                      </td>
                      <td
                        className={`py-3 pr-4 text-right font-semibold tabular-nums whitespace-nowrap ${
                          isCredit ? "text-emerald-600" : "text-ink"
                        }`}
                      >
                        {isCredit ? "+" : "−"}
                        {formatNaira(tx.amount)}
                      </td>
                      <td className="py-3 text-right font-medium tabular-nums whitespace-nowrap text-ink-2">
                        {formatNaira(tx.balanceAfter)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="mt-10 border-t border-line pt-6 text-center text-micro text-ink-3 print:mt-16">
          <p>This is a computer-generated account statement issued by PryvaLogs.</p>
          <p className="mt-0.5">For inquiries or transaction disputes, contact support at support@pryvalogs.com</p>
        </div>
      </div>
    </div>
  );
}
