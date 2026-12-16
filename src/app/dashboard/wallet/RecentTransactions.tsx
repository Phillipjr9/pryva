"use client";

import { useState, type ReactNode } from "react";

/** Keep ledger formatting on the server and filter only the displayed slice. */
export function RecentTransactions({ rows }: {
  rows: { direction: "in" | "out" | "unknown"; content: ReactNode }[];
}) {
  const [direction, setDirection] = useState("all");
  const visible = direction === "all" ? rows : rows.filter(row => row.direction === direction);
  return (
    <>
      <label className="mt-4 block text-meta font-semibold text-ink">Recent transactions
        <select className="field mt-1 block font-normal" value={direction} onChange={event => setDirection(event.target.value)}>
          <option value="all">All transactions</option>
          <option value="in">Money in</option>
          <option value="out">Money out</option>
        </select>
      </label>
      <p role="status" className="mt-2 text-meta text-ink-3">
        {visible.length ? `Showing ${visible.length} of ${rows.length} recent entries` : "No matching entries in recent transactions."}
      </p>
      <div className="mt-2 max-h-[26rem] divide-y divide-line/80 overflow-y-auto pr-1">
        {visible.map(row => row.content)}
      </div>
    </>
  );
}
