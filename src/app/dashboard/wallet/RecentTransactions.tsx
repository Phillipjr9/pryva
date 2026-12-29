"use client";

import { useState, type ReactNode } from "react";
import {
  TransactionDetailsModal,
  type TransactionDetails,
} from "@/components/dashboard/TransactionDetailsModal";

export interface RecentTransactionRow {
  direction: "in" | "out" | "unknown";
  searchText?: string;
  content: ReactNode;
  transaction?: TransactionDetails;
}

/** Filter the recent slice only; the full ledger remains available via export. */
export function RecentTransactions({
  rows,
}: {
  rows: RecentTransactionRow[];
}) {
  const [direction, setDirection] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedTx, setSelectedTx] = useState<TransactionDetails | null>(null);

  const normalized = query.trim().toLocaleLowerCase();
  const visible = rows.filter(
    (row) =>
      (direction === "all" || row.direction === direction) &&
      (!normalized ||
        (row.searchText ?? "").toLocaleLowerCase().includes(normalized)),
  );

  return (
    <>
      <div className="mt-4 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
        <label className="block min-w-0 text-meta font-semibold text-ink">
          Search recent activity
          <input
            type="search"
            className="field mt-1 block font-normal"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Description or reference"
          />
        </label>
        <label className="block min-w-0 text-meta font-semibold text-ink">
          Recent transactions
          <select
            className="field mt-1 block font-normal"
            value={direction}
            onChange={(event) => setDirection(event.target.value)}
          >
            <option value="all">All transactions</option>
            <option value="in">Money in</option>
            <option value="out">Money out</option>
          </select>
        </label>
      </div>

      <p role="status" className="mt-3 text-meta text-ink-3">
        {visible.length
          ? `Showing ${visible.length} of ${rows.length} recent entries`
          : "No matching entries in recent transactions."}
      </p>

      <div className="mt-1 max-h-[28rem] min-w-0 divide-y divide-line/80 overflow-y-auto pr-1">
        {visible.map((row, idx) => {
          if (row.transaction) {
            return (
              <button
                type="button"
                key={String(row.transaction.id ?? idx)}
                onClick={() => setSelectedTx(row.transaction ?? null)}
                className="group -mx-2 flex w-[calc(100%+1rem)] min-w-0 items-start text-left transition-colors hover:bg-lav-50/50 dark:hover:bg-lav-900/30 rounded-xl px-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-lav-600 focus-visible:outline-offset-1"
                aria-haspopup="dialog"
              >
                <div className="w-full pointer-events-none">{row.content}</div>
              </button>
            );
          }
          return <div key={idx}>{row.content}</div>;
        })}
      </div>

      <TransactionDetailsModal
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
      />
    </>
  );
}
