"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/services/catalog";
import type { EsimCatalogueItem } from "@/lib/services/esim/esim-catalog";
import { classifyEsimUsage, ESIM_USAGE_LABELS, type EsimUsageCategory } from "@/lib/services/esim/capabilities";

const PAGE = 24;
type UsageFilter = EsimUsageCategory | "all";

function capability(value: boolean | null | undefined): string {
  return value === true ? "Included" : value === false ? "Not included" : "Not listed";
}

/**
 * The catalogue, as a list rather than a destination lookup.
 *
 * Sorted by price and paged in bundles of 24 with an explicit count, because the
 * failure this page exists to fix was "I cannot tell whether this list is short or
 * whether it is all there is". The number at the top is the whole catalogue; the
 * number under the filters is what the current filter matches.
 */
export function EsimCatalogue({ items, truncated }: { items: EsimCatalogueItem[]; truncated: boolean }) {
  const [search, setSearch] = useState("");
  const [region, setRegion] = useState<string>("all");
  const [usage, setUsage] = useState<UsageFilter>("all");
  const [visible, setVisible] = useState(PAGE);

  const regions = useMemo(() => {
    const seen = new Map<string, number>();
    for (const item of items) seen.set(item.region, (seen.get(item.region) ?? 0) + 1);
    return [...seen.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => {
      if (region !== "all" && item.region !== region) return false;
      const itemUsage = classifyEsimUsage(item.supportsVoice, item.supportsSms);
      if (usage !== "all" && itemUsage !== usage) return false;
      if (!needle) return true;
      return `${item.name} ${item.region} ${item.dataLabel} ${item.validityLabel} ${item.countrySearch.join(" ")} ${ESIM_USAGE_LABELS[itemUsage]}`.toLowerCase().includes(needle);
    });
  }, [items, region, search, usage]);

  const shown = filtered.slice(0, visible);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto]">
        <label className="block">
          <span className="sr-only">Search eSIM plans</span>
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setVisible(PAGE);
            }}
            placeholder="Search a country, region or data allowance"
            className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-[0.875rem] text-ink outline-none placeholder:text-ink-3 focus:border-lav-400 focus:ring-4 focus:ring-lav-100"
          />
        </label>
        <label className="block">
          <span className="sr-only">Filter by region</span>
          <select
            value={region}
            onChange={(event) => {
              setRegion(event.target.value);
              setVisible(PAGE);
            }}
            className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-[0.875rem] text-ink sm:w-auto"
          >
            <option value="all">All regions ({items.length})</option>
            {regions.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Filter by voice and SMS support</span>
          <select
            value={usage}
            onChange={(event) => {
              setUsage(event.target.value as UsageFilter);
              setVisible(PAGE);
            }}
            className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-[0.875rem] text-ink sm:w-auto"
          >
            <option value="all">All plan types</option>
            {(Object.entries(ESIM_USAGE_LABELS) as [EsimUsageCategory, string][]).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      <p aria-live="polite" className="text-meta text-ink-3">
        {filtered.length} {filtered.length === 1 ? "plan" : "plans"} match
        {region === "all" && usage === "all" && !search.trim() ? "" : " this filter"}
        {truncated ? " · the cheapest plans are listed first" : ""}
      </p>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-cream/50 p-8 text-center">
          <p className="text-[0.875rem] font-semibold text-ink">No plan matches that</p>
          <p className="mt-1 text-meta text-ink-2">
            Try a country name, a region or another plan type — this does not mean the destination is unsupported.
          </p>
          {(search || region !== "all" || usage !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setRegion("all");
                setUsage("all");
                setVisible(PAGE);
              }}
              className="mt-3 text-meta font-semibold text-lav-700 underline underline-offset-2"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((item) => (
            <li key={item.id} data-spotlight className="dash-hover flex min-w-0 flex-col justify-between rounded-2xl border border-line bg-white p-3.5 [overflow-wrap:anywhere] sm:p-4">
              <div>
                <p className="text-micro font-semibold uppercase tracking-[0.12em] text-lav-700">{item.region}</p>
                <p className="mt-1 text-[0.875rem] font-semibold text-ink">{item.name}</p>
                <p className="mt-1 text-meta text-ink-2">
                  {item.dataLabel} · {item.validityLabel} ·{" "}
                  {item.global ? "Global plan" : item.destinations > 0 ? `${item.destinations} destination${item.destinations === 1 ? "" : "s"}` : "Coverage not listed"}
                </p>
                <p className="mt-2 inline-flex rounded-full border border-lav-200 bg-lav-50 px-2.5 py-1 text-micro font-semibold text-lav-800">
                  Plan type: {ESIM_USAGE_LABELS[classifyEsimUsage(item.supportsVoice, item.supportsSms)]}
                </p>
                <dl aria-label="Plan features" className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,4.75rem),1fr))] gap-1.5 text-micro">
                  {[
                    ["Number", item.includesPhoneNumber],
                    ["Calls", item.supportsVoice],
                    ["SMS", item.supportsSms],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-lg bg-cream/70 px-2 py-1.5">
                      <dt className="font-medium text-ink-3">{label}</dt>
                      <dd className="mt-0.5 font-semibold text-ink-2">{capability(value as boolean | null | undefined)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <p className="text-[0.9375rem] font-semibold tabular-nums sm:text-base text-ink">
                  {item.priceNgn === null ? "Price unavailable" : formatNaira(item.priceNgn)}
                </p>
                {item.purchasable && item.priceNgn !== null ? (
                  <Link
                    href={`/dashboard/esim/${encodeURIComponent(item.id)}`}
                    className="inline-flex min-h-11 items-center rounded-xl bg-lav-700 px-4 py-2 text-meta font-semibold text-white hover:bg-lav-800"
                  >
                    Buy eSIM
                  </Link>
                ) : (
                  <span className="text-right text-micro font-semibold leading-snug text-ink-3">
                    {item.priceNgn === null ? "Not available to buy" : "Not sellable at this price"}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {visible < filtered.length && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setVisible((current) => current + PAGE)}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-4 py-2.5 text-meta font-semibold text-ink-2 hover:border-lav-300 hover:text-lav-700"
          >
            Show more <span className="text-ink-3">({filtered.length - visible} remaining)</span>
          </button>
        </div>
      )}
    </div>
  );
}
