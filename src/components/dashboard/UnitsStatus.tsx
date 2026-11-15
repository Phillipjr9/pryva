import { formatUnitCount } from "@/lib/services/service-units";

/** A supplier-reported count is not a reservation; unknown is not zero. */
export function UnitsStatus({ stock = null }: { stock?: number | null }) {
  return (
    <span className="block rounded-md bg-cream/70 px-2.5 py-2 text-left">
      <span className="block text-[0.8125rem] font-medium uppercase tracking-[0.14em] text-ink-3">Stock reported</span>
      <span className="mt-0.5 block text-[0.8125rem] font-medium leading-tight text-ink">{formatUnitCount(stock, "Unknown")}</span>
    </span>
  );
}
