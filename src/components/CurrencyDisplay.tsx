"use client";

import { useState } from "react";
import { formatNaira } from "@/lib/services/catalog";
import { formatForeignEstimate, type TargetCurrency } from "@/lib/services/currency-reference";

export function CurrencyDisplay({
  amountNgn,
  showEstimate = true,
  className = "",
}: {
  amountNgn: number;
  showEstimate?: boolean;
  className?: string;
}) {
  const [currency, setCurrency] = useState<TargetCurrency>("USD");

  const toggleCurrency = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrency((prev) => (prev === "USD" ? "EUR" : prev === "EUR" ? "GBP" : "USD"));
  };

  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className="font-semibold tabular-nums">{formatNaira(amountNgn)}</span>
      {showEstimate && (
        <button
          type="button"
          onClick={toggleCurrency}
          title={`Click to cycle currency reference (currently ${currency})`}
          className="text-micro font-medium text-ink-3 transition-colors hover:text-lav-700 focus:outline-none"
        >
          {formatForeignEstimate(amountNgn, currency)}
        </button>
      )}
    </span>
  );
}
