import { formatUnitCount } from "@/lib/services/service-units";

/** Unknown stock is intentionally distinct from a confirmed zero. */
export function UnitsStatus({ stock = null }: { stock?: number | null }) {
  return (
    <span className="block rounded-md bg-cream/70 p-1.5 text-left sm:px-2.5 sm:py-2">
      <span className="block rounded-sm bg-white/50 px-1.5 py-1">
        <span className="block text-[0.8125rem] font-medium uppercase tracking-[0.14em] text-ink-3 sm:text-[0.8125rem]">Stock</span>
        <span className="mt-0.5 block text-[0.8125rem] font-medium leading-tight text-ink sm:text-[0.8125rem]">{formatUnitCount(stock, "Unknown")}</span>
      </span>
    </span>
  );
}
