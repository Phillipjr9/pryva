"use client";
import { PopularPlatforms } from "@/components/PopularPlatforms";
import { ListingArtwork } from "@/components/dashboard/ListingArtwork";
import { visibleItem } from "@/lib/services/visibility";

import { useEffect, useMemo, useState } from "react";
import { CategorySelect } from "./CategorySelect";
import { ServiceDirectory } from "./ServiceDirectory";
import { SavedServices } from "./SavedServices";
import Link from "next/link";
import { DigitalCategoryPicker } from "@/components/dashboard/DigitalCategoryPicker";
import { useLiveServiceExplorer, type LiveState } from "@/components/dashboard/useLiveServiceExplorer";
import { useDigitalExplorer } from "@/components/dashboard/useDigitalExplorer";
import { QuickShortcuts, type QuickShortcut } from "@/components/QuickShortcuts";
import { CountrySelector } from "@/components/dashboard/CountrySelector";
import { SUPPORTED_VIRTUAL_NUMBER_COUNTRIES } from "@/lib/content/number-countries";

import { formatNaira } from "@/lib/services/catalog";
import { formatUnitCount } from "@/lib/services/service-units";
import { explorerShortcuts, shortcutForExplorerItem } from "@/lib/services/quick-shortcuts";
import {

  customerReadinessSummary,
  SERVICE_STATE_LABEL,
  type ServiceReadinessEntry,
} from "@/lib/services/service-states";
import {
  buildServiceExplorer,
  EXPLORER_CATEGORIES,
  explorerCategory,
  explorerCountry,
  filterExplorerItems,
  mergeExplorerSources,
  type ExplorerCategory,
  type ExplorerFilter,
  type ExplorerItem,
} from "@/lib/services/service-explorer";

const PAGE_SIZE = 12;

/** Echoed link values are untrusted input: keep them short and let React escape them. */
function truncate(value: string) {
  const clean = value.trim();
  return clean.length > 24 ? `${clean.slice(0, 24)}\u2026` : clean;
}
const VERIFICATION_TAGS = ["Social", "Messaging", "Finance", "Travel", "Entertainment", "Work & other", "Other"];
const SOCIAL_TAGS = [
  "Followers",
  "Likes",
  "Views",
  "Subscribers",
  "Comments",
  "Shares",
  "Saves",
  "Members",
  "Plays",
  "Watch time",
  "Reactions",
];
const NUMBER_TAGS = ["Single use", "Rental", "Bundle"];
const DATA_TAGS = ["MTN", "Airtel", "Glo", "9mobile"];

/** Group related services in the compact category picker. */
const POPULAR_COUNTRIES = [
  { code: "ng", name: "Nigeria", desc: "Local numbers & data" },
  { code: "us", name: "United States", desc: "US numbers & proxies" },
  { code: "gb", name: "United Kingdom", desc: "UK verification numbers" },
  { code: "ca", name: "Canada", desc: "Canadian plans" },
  { code: "gh", name: "Ghana", desc: "Regional African plans" },
];

export function ServiceCard({ item, countryName, demo = false }: { item: ExplorerItem; countryName: string; demo?: boolean }) {
  const coverage = item.source === "live"
      ? (item.coverage === "catalog-country" ? `Reported region: ${countryName}` : item.coverage === "unconfirmed" ? "Country coverage unconfirmed" : "Not country-specific")
      : item.coverage === "catalog-country" ? `Catalog region: ${countryName}` : item.coverage === "unconfirmed" ? "Country coverage unconfirmed" : "Not filtered by country";
  const noAction = demo ? "Preview only" : item.orderingPaused ? "Ordering paused" : item.category === "verification" && item.source === "live"
    ? "Purchasing locked"
    : item.source === "live" ? "Ordering paused" : "Not available";
  const soldOut = item.stock === 0 && item.source === "live";
  const action = soldOut || item.orderingPaused ? null : item.action;
  const disabledLabel = soldOut ? "Out of stock" : noAction;
  const kind = item.category === "verification" ? "Single-use SMS" : item.tag === "Rental" ? "Number rental" : item.tag;
  const price = item.price;
  const sourceLabel = item.source === "live" ? "Live listing" : item.source === "tool" ? "Tool" : "Catalog";
  const priceLine = price !== null
    ? `${item.source === "live" ? "Indicative" : "Listed"} ${item.priceFrom ? "from " : "price "}${formatNaira(price)}`
    : action ? "See details" : "Price unavailable";

  return (
    <article className="offer-card glass-card-elevated group relative flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl p-4 [overflow-wrap:anywhere] sm:p-4.5">
      <div className="min-w-0 flex-1 break-words">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-micro font-medium">
          <span className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-micro font-bold tracking-wide ${
            item.tag === "Rental"
              ? "bg-purple-50 text-purple-900 border border-purple-200"
              : item.category === "verification"
                ? "bg-lav-50 text-lav-900 border border-lav-200"
                : item.category === "esim"
                  ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                  : "bg-lav-50 border border-lav-100/80 text-lav-700"
          }`}>{kind}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-cream-2/70 px-2.5 py-0.5 text-micro font-medium text-ink-3">
            {item.source === "live" && (
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
            )}
            {sourceLabel}
          </span>
        </div>
        <div className="mt-3 flex min-w-0 items-center gap-3">
          <ListingArtwork artwork={item.artwork} name={item.name} />
          <h3 className="min-w-0 text-[0.9375rem] font-bold leading-snug text-ink sm:text-base">{item.name}</h3>
        </div>
        {item.description !== item.name && item.description !== kind && <p className="mt-1.5 text-meta text-ink-2">{item.description}</p>}
        <p className="mt-1 text-meta text-ink-3">{item.detail ?? coverage}</p>
      </div>
      <div className="w-full border-t border-line/80 pt-3.5 tabular-nums">
        <div className="flex items-baseline justify-between gap-2">
          <p className="break-words text-[1rem] font-bold text-ink sm:text-[1.125rem]">{priceLine}</p>
        </div>
        {item.source !== "tool" && (
          <p className="mt-1.5 flex items-center gap-1.5 text-meta text-ink-2">
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                item.stock === 0 ? "bg-red-500 ring-2 ring-red-100" : item.stock !== null && item.stock <= 5 ? "bg-amber-400 ring-2 ring-amber-100" : item.stock !== null ? "bg-emerald-500 ring-2 ring-emerald-100" : "bg-line"
              }`}
              aria-hidden="true"
            />
            <span>Stock: </span><span className="font-medium text-ink">{formatUnitCount(item.stock, "Not reported")}</span>
          </p>
        )}
        {action ? (
          <Link
            prefetch={false}
            href={action.href}
            aria-label={action.label}
            className="mt-3.5 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-lav-700 to-lav-600 px-3 py-2.5 text-center text-micro font-bold text-white shadow-xs transition-all duration-150 hover:from-lav-800 hover:to-lav-700 hover:shadow-soft active:scale-[0.98] sm:min-h-11 sm:w-full sm:px-3 sm:text-meta"
          >
            <span>{action.label}</span>
            <svg className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 3.5L10.5 8L6 12.5" />
            </svg>
          </Link>
        ) : (
          <button
            type="button"
            disabled
            aria-label={disabledLabel}
            title={disabledLabel}
            className="mt-3.5 flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-cream/60 px-3 py-2.5 text-center text-micro font-semibold text-ink-3 disabled:cursor-not-allowed sm:min-h-11 sm:w-full sm:px-3 sm:text-meta"
          >
            <span>{disabledLabel}</span>
          </button>
        )}
      </div>
    </article>
  );
}

/** Preserve the checkout identity while returning shoppers to the shelf they used. */
function numberPlansOffer(item: ExplorerItem, countryCode: string): ExplorerItem {
  if (!item.action) return item;
  const locked = { ...item, action: null };
  if (!/^otp-[a-f0-9]{24}$/.test(item.id)) return locked;
  try {
    const url = new URL(item.action.href, "https://catalog.invalid");
    if (url.origin !== "https://catalog.invalid" || url.pathname !== `/dashboard/services/otp/${item.id}` ||
        url.searchParams.getAll("country").length !== 1 || url.searchParams.get("country") !== countryCode) return locked;
    url.searchParams.set("from", "numbers");
    return { ...item, action: { ...item.action, href: `${url.pathname}${url.search}${url.hash}` } };
  } catch {
    return locked;
  }
}

/**
 * The cheapest price and combined stock for one app, shown on its row so a
 * shopper can compare apps without expanding every row. Unknown prices or
 * stock are omitted rather than invented; a row with neither says so.
 */
function appGroupSummary(items: ExplorerItem[]): string {
  const prices = items.map((item) => item.price).filter((price): price is number => price !== null);
  const parts: string[] = [];
  if (prices.length) parts.push(`from ${formatNaira(Math.min(...prices))}`);
  if (items.every((item) => item.stock !== null)) {
    const total = items.reduce((sum, item) => sum + (item.stock ?? 0), 0);
    parts.push(total === 0 ? "Out of stock" : `${total} left`);
  }
  return parts.join(" · ") || "Price unavailable";
}

/** The verification feed is also the app-specific part of Virtual numbers & rentals. Keep
 * its status separate from rentals and retain every offer's own checkout link. */
function NumberAppOffers({
  demo, countryName, countryCode, feed, pending, search, shortcutKey, retryBlocked, onRetry,
}: {
  demo: boolean;
  countryName: string;
  countryCode: string;
  feed: LiveState | null;
  pending: boolean;
  search: string;
  shortcutKey: string | null;
  retryBlocked: boolean;
  onRetry: () => void;
}) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [openGroups, setOpenGroups] = useState(() => new Map<string, boolean>());
  const [visibleOffers, setVisibleOffers] = useState(() => new Map<string, number>());
  const groups = useMemo(() => {
    // This is the verification feed, not similarly named digital products or a
    // hand-written app list. A name groups options visually but never merges or
    // discards their individual price, stock, ID or action.
    // Pending or missing feeds are not proof of country coverage, even if a
    // cached or malformed payload happens to contain rows.
    const entries = filterExplorerItems(!pending && feed?.live ? feed.items : [], "verification", shortcutKey ? "" : search)
      .filter((item) => item.source === "live" && item.coverage === "catalog-country" && (!shortcutKey || shortcutForExplorerItem(item)?.key === shortcutKey));
    const byName = new Map<string, { name: string; items: ExplorerItem[] }>();
    for (const item of entries) {
      const key = item.name.trim().toLocaleLowerCase();
      const group = byName.get(key);
      if (group) group.items.push(item);
      else byName.set(key, { name: item.name, items: [item] });
    }
    return [...byName.entries()].map(([key, group]) => ({ key, ...group }));
  }, [feed, pending, search, shortcutKey]);
  const offers = groups.reduce((total, group) => total + group.items.length, 0);
  const retryable = feed?.reason === "error" || feed?.reason === "throttled";
  const unconfirmed = !feed || !feed.live || feed.failed || feed.partial;
  const cachedWarning = groups.length > 0 && unconfirmed && ["sign-in", "unconfigured", "environment", "funding", "throttled"].includes(feed?.reason ?? "");

  return (
    <section aria-labelledby="number-apps-title" aria-busy={pending || undefined} className="glass-panel mt-6 rounded-[1.75rem] p-4 sm:p-5 shadow-[0_8px_32px_-8px_rgba(79,59,131,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="number-apps-title" className="text-[1rem] font-bold text-ink sm:text-[1.125rem]">Apps for single-use numbers</h3>
          <p className="mt-0.5 text-meta text-ink-2">Choose a service to see its reported number offers for {countryName}. Availability and platform acceptance can change.</p>
        </div>
        {groups.length > 0 && (
          <span className="glass-pill rounded-full px-3 py-1 text-micro font-bold text-lav-800">
            {groups.length} {groups.length === 1 ? "app" : "apps"} · {offers} {offers === 1 ? "offer" : "offers"}{unconfirmed ? " shown" : ""}
          </span>
        )}
      </div>
      <div aria-live="polite" className="mt-2 text-meta text-ink-3">
        {groups.length > 0 && <p className="font-medium text-ink-3">{groups.length} {groups.length === 1 ? "service" : "services"} · {offers} {offers === 1 ? "offer" : "offers"}{unconfirmed ? " shown" : ""}</p>}
        {pending ? (
          <div className="flex items-center gap-2 font-medium text-lav-800">
            <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-lav-300 border-t-lav-700" aria-hidden="true" />
            <span>Loading app listings for {countryName}…</span>
          </div>
        ) : feed?.reason === "sign-in" ? <p>Your session has expired. <Link href="/login?next=%2Fdashboard%2Fservices" className="font-semibold underline">Sign in again</Link> to load apps.</p>
          : feed?.reason === "unconfigured" ? <p>App listings are not available yet.</p>
          : feed?.reason === "environment" ? <p>App listings are unavailable in this environment.</p>
          : feed?.reason === "funding" ? <p>App listings are paused while we restock.</p>
          : feed?.reason === "throttled" ? <p>App listings were requested too quickly. Please wait before retrying.</p>
          : unconfirmed ? <p>{groups.length ? "App listings may be incomplete or out of date." : "App listings are temporarily unavailable."}</p>
          : groups.length === 0 ? <p>{search.trim() ? `No app listings match your search for ${countryName}.` : `No app listings were reported for ${countryName}.`}</p>
          : null}
        {cachedWarning && <p>App listings may be incomplete or out of date.</p>}
        {feed?.fetchedAt && <p>Apps checked: <time dateTime={feed.fetchedAt}>{new Date(feed.fetchedAt).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}</time></p>}
        {!pending && retryable && <button type="button" onClick={onRetry} disabled={retryBlocked} className="mt-1 font-semibold text-lav-700 underline disabled:opacity-50">Retry apps</button>}
      </div>
      {pending && groups.length === 0 && (
        <div className="mt-3.5 grid grid-cols-1 gap-2.5 animate-pulse" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl border border-lav-100 bg-white p-3.5">
              <div className="size-10 rounded-xl bg-lav-100" />
              <div className="flex-1 space-y-1.5">
                <div className="h-4 w-32 rounded-md bg-lav-100" />
                <div className="h-3 w-48 rounded-md bg-lav-50" />
              </div>
              <div className="h-6 w-16 rounded-full bg-lav-100" />
            </div>
          ))}
        </div>
      )}
      <div className="mt-3.5 grid grid-cols-1 gap-2.5">
        {groups.slice(0, visible).map((group, index) => {
          const open = openGroups.get(group.key) ?? (index === 0 || !!search.trim());
          const limit = visibleOffers.get(group.key) ?? PAGE_SIZE;
          const panelId = `number-app-options-${index}`;
          return (
            <div key={group.key} className="overflow-hidden rounded-2xl border border-lav-200/70 bg-white shadow-xs transition-all duration-200 hover:border-lav-300 hover:shadow-[0_8px_24px_-6px_rgba(79,59,131,0.08)]">
              <h4 className="m-0">
                <button type="button" aria-expanded={open} aria-controls={open ? panelId : undefined}
                  onClick={() => setOpenGroups((current) => new Map(current).set(group.key, !open))}
                  className="offer-toggle flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-lav-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-lav-400">
                  <ListingArtwork artwork={group.items[0].artwork} name={group.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[0.9375rem] font-bold text-ink">{group.name}</span>
                    <span className="mt-0.5 block text-micro font-medium text-ink-3">{appGroupSummary(group.items)}</span>
                  </span>
                  <span className="shrink-0 rounded-full border border-lav-200/80 bg-lav-50 px-2.5 py-0.5 text-micro font-bold text-lav-800">
                    {group.items.length} {group.items.length === 1 ? "option" : "options"}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-lav-100/80 px-2.5 py-1 text-micro font-bold text-lav-800 transition-colors hover:bg-lav-200">
                    <span>{open ? "Hide" : "Show"}</span>
                    <svg className={`h-3 w-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 4.5L6 8L9.5 4.5" />
                    </svg>
                  </span>
                </button>
              </h4>
              {open && <div id={panelId} className="border-t border-lav-100 bg-lav-50/20 p-3.5 sm:p-4.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {group.items.slice(0, limit).map((item) => <ServiceCard demo={demo} key={item.id} item={numberPlansOffer(item, countryCode)} countryName={countryName} />)}
                </div>
                {limit < group.items.length && <button type="button" onClick={() => setVisibleOffers((current) => new Map(current).set(group.key, limit + PAGE_SIZE))}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-lav-200 bg-white px-4 py-2 text-micro font-bold text-lav-800 shadow-xs transition-colors hover:border-lav-300 hover:bg-lav-50">More options for {group.name} ({group.items.length - limit} remaining)</button>}
              </div>}
            </div>
          );
        })}
      </div>
      {visible < groups.length && <button type="button" onClick={() => setVisible((current) => current + PAGE_SIZE)}
        className="mt-3.5 rounded-full border border-lav-200 bg-white px-4 py-2.5 text-meta font-bold text-ink-2 shadow-xs transition-colors hover:border-lav-300 hover:text-lav-800">Show more apps ({groups.length - visible} remaining)</button>}
    </section>
  );
}

/** Keep country and category shareable, and allow Back to restore the choice. */
function writeSelection(country: string, category: ExplorerFilter) {
  const params = new URLSearchParams();
  if (country) params.set("country", country);
  if (category !== "all") params.set("category", category);
  const query = params.toString();
  const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
  if (next !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, "", next);
}

/**
 * What the live catalogue request did, in the customer's terms.
 *
 * The three "not live" cases are deliberately distinct: an environment with
 * live listings switched off and a deployment with no live integration are
 * both steady states, so they must not read as breakage or offer a Retry that
 * cannot change the answer. Only `error` and `throttled` are worth retrying.
 */

function liveUnavailableCopy(reason: LiveState["reason"]) {
  if (reason === "environment") return {
    lead: "Live availability is off in this environment.",
    rest: "Stock and coverage below come from the catalogue, so check each listing before ordering.",
  };
  if (reason === "unconfigured") return {
    lead: "Live stock isn\'t shown yet.",
    rest: "Stock and coverage below come from the catalogue, so check each listing before ordering.",
  };
  if (reason === "throttled") return {
    lead: "Live listings were refreshed too quickly.",
    rest: "Give it a minute and press Retry; the listings below are unaffected.",
  };
  if (reason === "sign-in") return {
    lead: "Your session has expired.",
    rest: "Sign in again to load live listings.",
  };
  if (reason === "funding") return {
    // Out of stock at the source, not out of order. Nothing here is the
    // customer's to fix, and no amount of retrying restocks it.
    lead: "Live listings are paused while we restock.",
    rest: "Nothing is wrong with your account or your orders; check back soon.",
  };
  if (reason === "error") return {
    lead: "Live listings are refreshing.",
    rest: "Live listings may be incomplete or out of date. Browse the catalogue below while the live feed syncs again.",
  };
  return {
    lead: "Live availability is not shown yet.",
    rest: "Check each listing for availability; stock and country coverage may be unconfirmed.",
  };
}

const SERVICE_COUNTRY_STORAGE_KEY = "pryva:selected-country";

function resolveExplorerCountry(initialCountry: string | null) {
  const explicit = explorerCountry(initialCountry)?.code;
  if (explicit) return explicit;
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(SERVICE_COUNTRY_STORAGE_KEY);
      const remembered = explorerCountry(stored)?.code;
      if (remembered) return remembered;
    } catch { /* Storage can be blocked; browsing and explicit country choices still work. */ }
  }
  return "ng";
}

export function ServiceExplorer({
  initialSearch = "",
  initialBrowseAll = false,
  topCategories,
  userId,
  initialCountry,
  initialCategory,
  hidden = [],
  initialRentals = false,
  rejectedCountry = null,
  rejectedCategory = null,
  readiness = [],
  initialAllEsimDestinations = false,
  reviewedItems = [],
  enableDigitalCatalogue = false,
}: {
  initialSearch?: string;
  initialBrowseAll?: boolean;
  topCategories?: ExplorerCategory[];
  userId?: string;
  initialCountry: string | null;
  initialCategory: string | null;
  hidden?: string[];
  initialRentals?: boolean;
  /** Link values the server could not honour, echoed so the reset is visible. */
  rejectedCountry?: string | null;
  rejectedCategory?: string | null;
  /**
   * What each category can actually do, computed by the server from the same
   * configuration the checkout reads. Absent in unit tests, where the hub still
   * renders — just without the labels.
   */
  readiness?: ServiceReadinessEntry[];
  initialAllEsimDestinations?: boolean;
  reviewedItems?: ExplorerItem[];
  enableDigitalCatalogue?: boolean;
}) {
  const [allEsimDestinations, setAllEsimDestinations] = useState(initialAllEsimDestinations);
  // Server and first browser render must agree. Restore a remembered country
  // after hydration, before displaying or requesting country-specific offers.
  const [country, setCountry] = useState(() => explorerCountry(initialCountry)?.code ?? "ng");
  const [countryReady, setCountryReady] = useState(() => !!explorerCountry(initialCountry));
  const [category, setCategory] = useState<ExplorerFilter>(() => explorerCategory(initialCategory));
  const [search, setSearch] = useState(initialSearch);
  // Keep the catalogue's current query while a shortcut filters loaded items.
  // This avoids restarting paginated reads or losing an existing search page.
  const [quickSelection, setQuickSelection] = useState<(QuickShortcut & { catalogueSearch: string }) | null>(null);
  const [tag, setTag] = useState(initialRentals && category === "numbers" ? "Rental" : "all");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [platformOpen, setPlatformOpen] = useState<Record<string, boolean>>({});
  const [groupVisible, setGroupVisible] = useState<Record<string, number>>({});
  const [submittedSearch, setSubmittedSearch] = useState(initialSearch);
  const liveQuery = submittedSearch && search.trim() === submittedSearch ? submittedSearch : "";
  // Search the full live catalogue as the shopper types, not only the page
  // already loaded. Typing filters loaded items instantly; after a short pause
  // the whole catalogue is searched, so a service that is not on the first
  // page is still found without pressing Enter or hunting for a button.
  // Shortcuts filter loaded items and must not start a server search.
  useEffect(() => {
    if (quickSelection) return;
    const query = search.trim();
    if (query === submittedSearch) return;
    const timer = setTimeout(() => setSubmittedSearch(query), 450);
    return () => clearTimeout(timer);
  }, [search, submittedSearch, quickSelection]);
  const [browseAll, setBrowseAll] = useState(initialBrowseAll);
  const directory = category === "all" && topCategories !== undefined && !browseAll;
  const demo = readiness.some(entry => entry.state === "demo");
  const popular = category === "social" ? "social" : category === "verification" || (category === "numbers" && !initialRentals && !hidden.includes("verification")) ? "verification" : null;
  const phone = category === "numbers" || category === "verification";
  const shop = category !== "all" && topCategories !== undefined;
  const showDigital = enableDigitalCatalogue && !phone && !["social", "email", "tools", "proxies"].includes(category);
  const disconnected = category === "verification" && !demo && readiness.some(entry => entry.id === category && entry.state === "unavailable");
  const supportedPhoneCountry = !phone || (SUPPORTED_VIRTUAL_NUMBER_COUNTRIES as readonly string[]).includes(country);
  const loadFeeds = countryReady && supportedPhoneCountry && category !== "data" && !directory && !disconnected;
  const [liveRevision, setLiveRevision] = useState(0);
  const [esimCountries, setEsimCountries] = useState<string[] | null>(null);
  const liveState = useLiveServiceExplorer(country, liveRevision, category === "esim" && allEsimDestinations, category, loadFeeds, liveQuery);
  useEffect(() => {
    const reported = liveState?.esimFeed?.reportedCountries;
    if (!reported) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) setEsimCountries(reported); });
    return () => { active = false; };
  }, [liveState?.esimFeed?.reportedCountries]);
  const [stockOnly, setStockOnly] = useState(true);
  const selectedCountry = explorerCountry(country);
  const selectedCategory = EXPLORER_CATEGORIES.find((entry) => entry.id === category);
  const [subcategory, setSubcategory] = useState<{ id: string; name: string; root?: string } | null>(null);
  const digital = useDigitalExplorer(showDigital && loadFeeds, category, quickSelection?.catalogueSearch ?? search, stockOnly, subcategory);
  const items = useMemo(() => {
    const base = subcategory ? [] : buildServiceExplorer(country);
    // Retain the feed's category metadata, but prefer the reviewed checkout for
    // the same opaque product ID. Never deduplicate by similar product names.
    const reviewedById = new Map(reviewedItems.map((item) => [item.id, item]));
    const catalogue = digital.items.map((item) => {
      const reviewed = reviewedById.get(item.id);
      return reviewed && !item.orderingPaused ? { ...item, action: reviewed.action } : item;
    });
    const loadedIds = new Set(catalogue.map((item) => item.id));
    return mergeExplorerSources([
      !subcategory && liveState?.country === country ? liveState.items : [], base, catalogue,
      subcategory ? [] : reviewedItems.filter((item) => !loadedIds.has(item.id)),
    ]).filter(item => visibleItem(hidden, item));
  }, [country, liveState, digital.items, reviewedItems, subcategory, hidden]);
  // An unresolved or failed verification feed is not a zero-stock result. The
  // hook can be null for the first render or immediately after a country switch.
  const verificationPending = category === "verification" && !!selectedCountry && (!liveState || liveState.country !== country || liveState.loading);
  const verificationUnavailable = category === "verification" && !verificationPending && !!liveState &&
    (!liveState.live || liveState.failed || liveState.partial);
  const appFeed = hidden.includes("verification") ? null : liveState?.verificationFeed ?? null;
  const numberAppsPending = !hidden.includes("verification") && category === "numbers" && (!liveState || !appFeed || liveState.verificationLoading);
  const numberAppsUnconfirmed = category === "numbers" && !!appFeed && (!appFeed.live || appFeed.failed || appFeed.partial);

  // Only actual, settled live feeds can contribute app shortcuts. In particular,
  // an unconnected feed's malformed rows or a previous country's results must
  // never become an implied platform listing. Partial/cached feeds keep their
  // existing warnings and do not imply stock or checkout availability.
  const shortcutLiveIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [feed, pending] of [
      [liveState?.verificationFeed, liveState?.verificationLoading],
      [liveState?.socialFeed, liveState?.socialLoading],
      [liveState?.numbersFeed, liveState?.numbersLoading],
    ] as const) {
      if (feed?.live && !pending) for (const item of feed.items) ids.add(item.id);
    }
    return ids;
  }, [liveState]);
  const quickChoices = useMemo(() => {
    const candidates = category === "numbers"
      ? !numberAppsPending && appFeed?.live ? appFeed.items : []
      : filterExplorerItems(items, category, "");
    return explorerShortcuts(candidates.filter((item) => item.source !== "live" || shortcutLiveIds.has(item.id)));
  }, [items, category, numberAppsPending, appFeed, shortcutLiveIds]);
  const filtered = useMemo(() => {
    const matches = filterExplorerItems(items, category, quickSelection ? "" : search, tag);
    if (category === "numbers" && tag === "all") matches.sort((a, b) => Number(b.tag === "Rental") - Number(a.tag === "Rental"));
    return quickSelection ? matches.filter((item) => (item.source !== "live" || shortcutLiveIds.has(item.id)) && shortcutForExplorerItem(item)?.key === quickSelection.key) : matches;
  }, [items, category, search, tag, quickSelection, shortcutLiveIds]);
  /**
   * Social promotion lists every offer in the live catalogue, which is hundreds
   * rather than a handful. Grouping by platform keeps that navigable: each one
   * collapses to a header with its count and opens to its own paginated grid.
   * The server already orders by platform, so insertion order is the shelf order.
   */
  const platformGroups = useMemo(() => {
    if (category !== "social") return null;
    const groups = new Map<string, ExplorerItem[]>();
    for (const item of filtered) {
      const key = item.platform ?? "Other platforms";
      const bucket = groups.get(key);
      if (bucket) bucket.push(item);
      else groups.set(key, [item]);
    }
    return [...groups.entries()].map(([platform, entries]) => ({ platform, items: entries }));
  }, [category, filtered]);
  // A search or a type filter must reveal its own matches, so filtering opens
  // every section regardless of what was collapsed while browsing.
  const filtering = search.trim().length > 0 || tag !== "all";
  function chooseType(type: string) {
    if (category === "numbers" && (quickSelection || liveQuery) && type !== "all" && type !== "Single use") clearQuickSelection();
    setTag(type);
    setVisible(PAGE_SIZE);
  }

  const tags = category === "verification"
    ? VERIFICATION_TAGS
    : category === "social"
    ? SOCIAL_TAGS
    : category === "numbers"
    ? hidden.includes("verification") ? ["Rental"] : NUMBER_TAGS
    : category === "data"
    ? DATA_TAGS
    : [];

  const readinessById = useMemo(() => new Map(readiness.map((entry) => [entry.id, entry])), [readiness]);
  const selectedReadiness = category === "all" ? null : readinessById.get(category) ?? null;
  const summary = customerReadinessSummary(readiness);


  useEffect(() => {
    if (countryReady) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setCountry(resolveExplorerCountry(null));
      setCountryReady(true);
    });
    return () => { active = false; };
  }, [countryReady]);

  useEffect(() => {
    if (!countryReady || supportedPhoneCountry) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) setCountry("ng"); });
    return () => { active = false; };
  }, [countryReady, supportedPhoneCountry]);

  useEffect(() => {
    if (!countryReady || !supportedPhoneCountry) return;
    try { window.localStorage.setItem(SERVICE_COUNTRY_STORAGE_KEY, country); }
    catch { /* Remembering a preference is optional, not a reason to crash. */ }
  }, [country, countryReady, supportedPhoneCountry]);

  // Handle browser back/forward when a history entry from another page is restored.
  useEffect(() => {
    function restoreSelection() {
      setBrowseAll(false);
      const params = new URLSearchParams(window.location.search);
      setCountry(explorerCountry(params.get("country"))?.code ?? resolveExplorerCountry(null));
      setSubcategory(null);
      setCategory(explorerCategory(params.get("category")));
      setAllEsimDestinations(params.get("allDestinations") === "1");
      setSearch("");
      setQuickSelection(null);
      setTag("all");
      setVisible(PAGE_SIZE);
    }
    window.addEventListener("popstate", restoreSelection);
    return () => window.removeEventListener("popstate", restoreSelection);
  }, []);

  function chooseCountry(code: string) {
    const next = explorerCountry(code)?.code ?? (country || "ng");
    setAllEsimDestinations(false);
    setCountry(next);
    if (next !== country) setLiveRevision(0);
    setTag("all");
    setSearch("");
    setQuickSelection(null);
    setVisible(PAGE_SIZE);
    writeSelection(next, category);
  }

  function chooseCategory(next: ExplorerFilter) {
    setBrowseAll(false);
    setSubcategory(null);
    setSubmittedSearch("");
    setCategory(next);
    setTag("all");
    setSearch("");
    setQuickSelection(null);
    setVisible(PAGE_SIZE);
    writeSelection(country, next);
  }

  function clearQuickSelection() {
    setQuickSelection(null);
    setSearch("");
    setSubmittedSearch("");
    setVisible(PAGE_SIZE);
  }

  function chooseShortcut(key: string) {
    const option = quickChoices.find((choice) => choice.key === key);
    if (!option) return;
    if (quickSelection?.key === key) { clearQuickSelection(); return; }
    setQuickSelection({ ...option, catalogueSearch: quickSelection?.catalogueSearch ?? search });
    setSearch(option.label);
    // A previously selected type could otherwise hide the chosen app entirely.
    setTag("all");
    setVisible(PAGE_SIZE);
  }

  const shortcuts = <QuickShortcuts
              key={`${country}:${category}:${subcategory?.id ?? ""}`}
              label="Quick app and product shortcuts"
              title={category === "numbers" || category === "verification" ? "Find an app:" : category === "social" ? "Find a platform:" : category === "email" ? "Find an app or provider:" : "Find an app or product:"}
              description="These shortcuts filter loaded listings, which may be incomplete or out of date. Check stock, region and checkout on each offer."
              options={quickChoices}
              selected={quickSelection?.key ?? null}
              onSelect={chooseShortcut}
              onClear={clearQuickSelection}
            />;

  const rejectedNotice = rejectedCountry || rejectedCategory ? (
    <p role="status" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-meta leading-relaxed text-amber-900">

      <span>
        That link asked for{rejectedCountry ? <> country <strong className="font-semibold">&ldquo;{truncate(rejectedCountry)}&rdquo;</strong></> : null}
        {rejectedCountry && rejectedCategory ? " and" : null}
        {rejectedCategory ? <> category <strong className="font-semibold">&ldquo;{truncate(rejectedCategory)}&rdquo;</strong></> : null},
        which isn&rsquo;t something we list, so the selection was reset instead of guessing. Check your selection.
      </span>
    </p>
  ) : null;
  if (!countryReady) return <div className="grid gap-4">{rejectedNotice}<p role="status" className="text-meta text-ink-2">Restoring your country selection…</p></div>;

  const savedServices = userId && <SavedServices hidden={hidden} key={userId} userId={userId} current={category} onChoose={chooseCategory} />;
  if (directory) return <div>
    {rejectedNotice}
    <h1 className="text-2xl font-semibold tracking-tight">Marketplace</h1>
    <ServiceDirectory hidden={hidden} ranked={topCategories} readiness={readiness} choose={chooseCategory} browse={() => setBrowseAll(true)} />
    {savedServices}
  </div>;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="mt-1 text-[1.375rem] font-semibold leading-tight text-ink sm:text-[1.9rem]">{category === "topups" && hidden.includes("stars") ? "Digital top-ups" : selectedCategory?.label ?? "Marketplace"}</h1>
          <p className="mt-1 text-meta text-ink-2">{phone ? category === "verification" ? "Receive one SMS code for the app you choose." : "Choose a number plan or rental duration." : selectedCategory?.description ?? "Choose a service to see available offers."}</p>
        </div>
        <Link prefetch={false} href="/dashboard/orders" className="tap inline-flex items-center gap-1 text-meta font-semibold text-lav-700 hover:underline">My orders </Link>
      </div>

      {rejectedNotice}

      {phone || shop ? (
        <button type="button" className="tap w-fit text-meta font-semibold text-lav-700" onClick={() => chooseCategory("all")}>← All services</button>
      ) : (
      <section aria-labelledby="categories-title" className="rounded-[1.75rem] border border-lav-200/80 dark:border-line bg-gradient-to-b from-white via-[#fffdfa] to-lav-50/20 dark:from-[#140f22] dark:via-[#140f22] dark:to-lav-950/20 p-5 shadow-[0_4px_24px_-6px_rgba(79,59,131,0.06)] sm:p-6">
        <div className="grid items-start gap-3 md:grid-cols-2">
          <div className="min-w-0">
            <h2 id="categories-title" className={selectedCategory ? "sr-only" : "font-semibold text-ink"}>Choose a service</h2>
            <CategorySelect hidden={hidden} category={category} readiness={readiness} chooseCategory={chooseCategory} />
          </div>
          {(!selectedCountry || ["all", "numbers", "verification", "esim", "topups", "data", "proxies", "games", "gift-cards", "subscriptions", "prepaid"].includes(category)) && (
            <div className="min-w-0">
              <h2 id="choose-country-title" className={selectedCategory ? "sr-only" : "font-semibold text-ink"}>Country for relevant offers</h2>
              <div className="mt-3 sm:mt-4">
                <CountrySelector id="service-country" value={country} onChange={chooseCountry} />
              </div>
            </div>
          )}
        </div>
        {!selectedCategory && summary ? <p className="mt-2 text-meta text-ink-3">{summary} Labels describe setup, not current stock. Check each listing for availability.</p> : null}
        {!selectedCategory && savedServices}

        {browseAll && <button type="button" className="mt-3 text-meta font-semibold text-lav-700 underline" onClick={() => chooseCategory("all")}>Back to service categories</button>}
        {!hidden.includes("accounts") && (category === "all" || category === "accounts") && <p className="mt-3 text-meta leading-relaxed text-ink-2">
          Looking for paid email or social accounts? <Link href="/dashboard/accounts" className="font-semibold text-lav-700 underline underline-offset-2">Browse account listings</Link> without choosing a country. {!hidden.includes("email") && category === "all" && <>For a free disposable address, <Link href="/dashboard/inbox" className="font-semibold text-lav-700 underline underline-offset-2">open the temporary inbox</Link>.</>}
        </p>}
        {selectedReadiness && !demo && selectedReadiness.state !== "buy" && selectedReadiness.state !== "free" ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-line bg-white px-3.5 py-2.5 text-meta text-ink-2">
            <span className="min-w-0 flex-1">
              <strong className="font-semibold text-ink">{SERVICE_STATE_LABEL[selectedReadiness.state]}.</strong>{" "}
              {selectedReadiness.detail}
            </span>
            <Link
              href={`/dashboard/support#ask=${encodeURIComponent(`When will ${selectedReadiness.label} be available to order?`)}`}
              className="shrink-0 font-semibold text-lav-700 underline underline-offset-2"
            >
              Ask about it
            </Link>
          </div>
        ) : null}
      </section>
      )}
      {shop && !phone && selectedReadiness && !demo && !["buy", "free"].includes(selectedReadiness.state) && <p role="note" className="text-meta text-ink-2">{selectedReadiness.detail}</p>}
      {selectedCategory && !disconnected && <div className="order-last">{savedServices}</div>}

      {disconnected ? (
        <p role="status" className="rounded-2xl border border-line bg-white p-5 text-ink-2">SMS verification is temporarily unavailable. No new numbers can be ordered right now.</p>
      ) : !selectedCountry ? (
        <div className="rounded-[1.75rem] border border-dashed border-lav-200 bg-white/80 p-8 text-center sm:p-10 shadow-xs">

          <h2 className="mt-3 text-[1rem] font-bold text-ink">Choose a country to explore</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[0.8125rem] leading-relaxed text-ink-2">We&apos;ll show service categories and available listings after you make your selection.</p>
          <div className="mx-auto mt-5 grid max-w-xl grid-cols-2 gap-2.5 sm:mt-6 sm:grid-cols-3 sm:gap-3">
            {POPULAR_COUNTRIES.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => chooseCountry(c.code)}
                className="flex flex-col items-center justify-center rounded-2xl border border-lav-200/80 bg-white p-3.5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-lav-300 hover:shadow-soft"
              >
                <span className="mt-2 text-[0.875rem] font-bold text-ink">{c.name}</span>
                <span className="mt-0.5 text-micro text-ink-3">{c.desc}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>


          {((!phone && !shop) || (shop && liveState?.partial && liveState.items.length > 0) || (category === "verification" && ((liveState?.partial && liveState.items.length > 0) || liveState?.reason === "environment" || liveState?.reason === "unconfigured"))) && <div role="note" className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-meta leading-relaxed border-amber-200 bg-amber-50/70 text-amber-900`}>

            {verificationPending || numberAppsPending || liveState?.loading ? <p><strong>Checking live availability.</strong> Results will appear as soon as the catalogue responds.</p>
              : numberAppsUnconfirmed && !liveState?.reason ? <p><strong>App availability is not confirmed.</strong> General plans and rentals can still be browsed below. <Link prefetch={false} href="/dashboard/orders" className="font-semibold underline underline-offset-2">View existing orders</Link>.</p>
              : liveState?.country === country && liveState.live && liveState.reason !== "funding" && !liveState.partial && !liveState.failed && !numberAppsUnconfirmed ? <p><strong>Live listings loaded.</strong> Available listings, catalog plans and tools are labelled separately. Prices and coverage can change. {!hidden.includes("esim") && <><Link href="/dashboard/esim" className="font-semibold underline underline-offset-2">Check current eSIM plans</Link> or </>}<Link prefetch={false} href="/dashboard/orders" className="font-semibold underline underline-offset-2">view existing orders</Link>.</p> : <p><strong>{liveUnavailableCopy(liveState?.country === country ? liveState.reason : null).lead}</strong>{" "}{liveUnavailableCopy(liveState?.country === country ? liveState.reason : null).rest} <Link prefetch={false} href="/dashboard/orders" className="font-semibold underline underline-offset-2">View existing orders</Link>.</p>}
          </div>}

          <section aria-labelledby="services-title" aria-busy={verificationPending || numberAppsPending || undefined} className="min-w-0 rounded-[1.75rem] border border-lav-200/80 bg-gradient-to-b from-[#ffffff] via-[#fffdfa] to-lav-50/20 p-4 shadow-[0_4px_24px_-6px_rgba(79,59,131,0.06)] sm:p-6">
            {(phone || shop) && <div className="grid items-end gap-3.5 sm:grid-cols-2">
              <div>
                <CountrySelector compact id="service-country" value={country} onChange={chooseCountry} countryCodes={phone ? SUPPORTED_VIRTUAL_NUMBER_COUNTRIES : category === "esim" ? (esimCountries ?? []) : undefined} missingLabel={category === "esim" ? "coverage unconfirmed" : undefined} />
                {category === "esim" && <p className="mt-1 text-micro text-ink-3">{esimCountries === null ? (!liveState || liveState.loading ? "Checking reported destinations…" : "Destinations could not be confirmed. Try again or browse all plans.") : liveState?.partial ? "Reported destinations may be incomplete. Global plans may have unconfirmed coverage." : "Countries named in the eSIM catalogue. Coverage and availability can change; global plans may have unconfirmed destinations."}</p>}
              </div>
              <label className="text-meta font-semibold text-ink-2">{category === "verification" ? "App" : "Search"}
                <div className="relative mt-2">
                  <input
                    type="search"
                    maxLength={128}
                    value={search}
                    onChange={event => { setQuickSelection(null); setSearch(event.target.value); setVisible(PAGE_SIZE); }}
                    onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { setQuickSelection(null); setSubmittedSearch(search.trim()); setVisible(PAGE_SIZE); } }}
                    aria-label="Search services"
                    placeholder={category === "verification" ? "Search apps (e.g. WhatsApp, OpenAI)" : category === "esim" ? "Search data plans" : category === "numbers" ? "Search by number type, duration or app (e.g. rental, single use, 30 days)" : "Search plans or apps"}
                    className="block min-h-12 w-full rounded-2xl border border-lav-200/90 bg-white px-4 py-2.5 font-normal text-ink shadow-xs transition-all placeholder:text-ink-3/70 focus:border-lav-400 focus:outline-none focus:ring-4 focus:ring-lav-200/50"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => { setSearch(""); setSubmittedSearch(""); setQuickSelection(null); setVisible(PAGE_SIZE); }}
                      aria-label="Clear search"
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-3 hover:bg-cream hover:text-ink"
                    >
                      <svg className="h-4 w-4" viewBox="0 0 16 16" fill="currentColor">
                        <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
                      </svg>
                    </button>
                  )}
                </div>
              </label>
            </div>}
            {phone && selectedReadiness?.state === "paused" && !demo && <p role="note" className="mt-3 text-meta">{selectedReadiness.detail}</p>}
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="services-title" className={selectedCategory ? "sr-only" : "font-semibold"}>{selectedCategory ? `Explore ${selectedCategory.label}` : "Explore services"}</h2>
                {liveState?.partial && liveState.fetchedAt && <time className="text-meta" dateTime={liveState.fetchedAt}>{liveState.fetchedAt.slice(0,19).replace("T", " ")} UTC</time>}
                <p aria-live="polite" className="mt-1 text-meta text-ink-3">
                  {verificationPending && filtered.length === 0 ? "Loading SMS OTP verification listings…"
                    : verificationUnavailable && filtered.length === 0 ? "SMS OTP verification listings are unavailable right now"
                    : category === "numbers" ? <>{filtered.length} general plan or rental {`listing${filtered.length === 1 ? "" : "s"}`}</>
                    : <>{filtered.length} {`listing${filtered.length === 1 ? "" : "s"}`}{verificationPending ? " so far" : ""}</>}
                  {(!shop || phone || category === "esim" && !allEsimDestinations) && <> · {selectedCountry.name} selected</>}
                </p>
              </div>
              {!phone && !(shop && category === "esim") && <div className="relative w-full sm:max-w-[260px]">

                <input type="search" maxLength={128} value={search} onChange={(event) => { setQuickSelection(null); setSearch(event.target.value); setVisible(PAGE_SIZE); }} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { setQuickSelection(null); setSubmittedSearch(search.trim()); setVisible(PAGE_SIZE); } }} aria-label="Search services" placeholder="Search services or platforms" className="min-h-11 w-full rounded-2xl border border-lav-200/90 bg-white py-2 px-3.5 text-meta text-ink shadow-xs outline-none placeholder:text-ink-3 focus:border-lav-400 focus:ring-4 focus:ring-lav-100" />
              </div>}
            </div>

            {popular && <PopularPlatforms service={popular} query={search} onSearch={term => {
              setQuickSelection(null);
              setSearch(term);
              setSubmittedSearch(term);
              setTag("all");
              setVisible(PAGE_SIZE);
              setPlatformOpen({});
              setGroupVisible({});
            }} />}
            {!hidden.includes("accounts") && category === "email" && <div role="note" className="mt-4 rounded-xl border border-lav-200 bg-lav-50/60 p-3 text-meta leading-relaxed text-ink-2">
              <p><strong className="text-ink">Looking to buy an email account?</strong> Temporary inbox and email verification services are separate from paid accounts. Browse paid email accounts, including Gmail and others when listed, in Social &amp; Digital Accounts. Availability and checkout depend on the listing.</p>
              <Link href="/dashboard/accounts" className="mt-2 inline-block font-semibold text-lav-700 underline underline-offset-2">Browse email accounts</Link>
            </div>}

            {quickChoices.length > 0 ? shortcuts : null}

            {showDigital && <details className="mt-3"><summary className="cursor-pointer text-meta font-semibold text-lav-700">Filter products</summary><label className="mt-3 flex items-center gap-2 text-meta text-ink-2"><input type="checkbox" checked={stockOnly} onChange={(event) => { setStockOnly(event.target.checked); setVisible(PAGE_SIZE); }} />Show catalogue listings with reported stock only</label></details>}
            {enableDigitalCatalogue && category === "subscriptions" && <p className="mt-2 text-meta text-ink-2">Browse subscription product types below or search by product name. {stockOnly ? "Out-of-stock and unknown-stock listings are hidden; clear the stock filter to include them." : "All reported availability states are included; ordering is checked separately."} Use load more to browse remaining catalogue pages.</p>}
            {showDigital && <DigitalCategoryPicker key={category} category={category} onSelect={(entry) => { setSubcategory(entry); if (quickSelection) clearQuickSelection(); setVisible(PAGE_SIZE); }} />}
            {category === "esim" && <label className="mt-3 flex items-center gap-2 text-meta text-ink-2"><input type="checkbox" checked={allEsimDestinations} onChange={(event) => { setAllEsimDestinations(event.target.checked); setVisible(PAGE_SIZE); }} />Browse all destinations</label>}
            {showDigital && <div className="mt-3 text-meta text-ink-3" aria-live="polite">
              {!shop && <p>Search filters the listings loaded in this category; load more pages to see further matches.</p>}
              {!shop && <p>Offers are grouped by service, across catalogues. Check each offer’s region and terms before buying; digital catalogue coverage is unconfirmed.</p>}
              {digital.loading && (
                <div className="flex items-center gap-2 font-medium text-lav-800">
                  <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-lav-300 border-t-lav-700" aria-hidden="true" />
                  <span>Loading more service offers…</span>
                </div>
              )}
              {digital.error && <p>
                {digital.reason === "environment" ? "The digital catalogue is unavailable in this environment."
                  : digital.reason === "unconfigured" ? "The digital catalogue is not available yet."
                  : digital.reason === "sign-in" ? <>Your session has expired. <Link href="/login?next=%2Fdashboard%2Fservices" className="font-semibold underline">Sign in again</Link> to load digital listings.</>
                  : digital.reason === "throttled" ? "Digital listings were requested too quickly. Wait a little before trying again."
                  : "Some listings could not be loaded from the digital catalogue."}{" "}
                {digital.retryBlocked && (digital.reason === "error" || digital.reason === "throttled") && "Please wait for the cooldown to finish. "}
                {(digital.reason === "error" || digital.reason === "throttled") && <button type="button" onClick={digital.retry} disabled={digital.loading || digital.loadingMore || digital.retryBlocked} className="font-semibold underline disabled:opacity-50">Retry catalogue</button>}
              </p>}
              {digital.limited && <p>Search results are limited. Browse category pages for more offers.</p>}
            </div>}

            {category !== "verification" && tags.length > 0 && (
              <>
                <label className="mt-4 block border-t border-lav-200/70 pt-4 text-meta font-semibold text-ink sm:hidden">Service type
                  <select className="field mt-1 block font-normal" value={tag} onChange={event => chooseType(event.target.value)}>
                    <option value="all">All types</option>
                    {tags.map(type => <option key={type}>{type}</option>)}
                  </select>
                </label>
                <div className="mt-4 hidden flex-wrap sm:flex gap-2 border-t border-lav-200/70 pt-4" role="group" aria-label="Service types">
                  <button
                    type="button"
                    onClick={() => chooseType("all")}
                    aria-pressed={tag === "all"}
                    className={`tap-row rounded-full px-3.5 py-1.5 text-micro font-bold transition-all duration-150 ${
                      tag === "all"
                        ? "bg-lav-700 text-white shadow-soft ring-2 ring-lav-300/60"
                        : "border border-line bg-white text-ink-2 hover:border-lav-300 hover:text-lav-800 hover:bg-lav-50/50"
                    }`}
                  >
                    All types
                  </button>
                  {tags.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => chooseType(type)}
                      aria-pressed={tag === type}
                      className={`tap-row rounded-full px-3.5 py-1.5 text-micro font-bold transition-all duration-150 ${
                        tag === type
                          ? "bg-lav-700 text-white shadow-soft ring-2 ring-lav-300/60"
                          : "border border-line bg-white text-ink-2 hover:border-lav-300 hover:text-lav-800 hover:bg-lav-50/50"
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </>
            )}

            {liveState?.loading && <p role="status" className="mt-3 text-meta text-ink-3">Live listings are still loading. Available feeds are shown as they arrive.</p>}
            {liveState?.country === country && (liveState.reason === "funding" || liveState.reason === "throttled" || liveState.reason === "error" || liveState.reason === "sign-in") && (
              <p role="status" className="mt-4 text-meta text-amber-800">
                {liveState.reason === "sign-in" ? <>Your session has expired. <Link href="/login?next=%2Fdashboard%2Fservices" className="font-semibold underline">Sign in again</Link>.</>
                  : liveState.reason === "throttled" ? "Live listings were refreshed too quickly."
                  : liveState.reason === "funding" ? "Live listings are paused while we restock." : "Some live listings could not be loaded."}{" "}
                {liveState.reason === "error" && liveState.affectedFeeds.length > 0 && <span>Affected: {liveState.affectedFeeds.join(", ")}. </span>}
                {/* No Retry on a funding gap or signed-out session. */}
                {liveState.retryBlocked && (liveState.reason === "error" || liveState.reason === "throttled") && "Please wait before retrying. "}
                {(liveState.reason === "error" || liveState.reason === "throttled") && <button type="button" className="font-semibold underline disabled:opacity-50" disabled={!liveState.canRetry} onClick={() => setLiveRevision((value) => value + 1)}>Retry</button>}
              </p>
            )}
            {category === "numbers" && filtered.length > 0 && <h3 className="mt-5 text-[1rem] font-bold text-ink">{tag === "Rental" ? "Number rentals" : tag === "Single use" ? "Single-use plans" : "General plans & rentals"}</h3>}
            {platformGroups ? (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:mt-4 sm:gap-3">
                {platformGroups.map((group, index) => {
                  // Browsing opens the first platform only; the rest stay as
                  // headers so 300 offers do not arrive as 300 cards at once.
                  const open = filtering || (platformOpen[group.platform] ?? index === 0);
                  const limit = groupVisible[group.platform] ?? PAGE_SIZE;
                  // The panel is only mounted while open, so aria-controls is
                  // omitted when collapsed rather than naming a missing element.
                  const panelId = `platform-panel-${index}`;
                  return (
                    <section key={group.platform} className="overflow-hidden rounded-2xl border border-lav-200/70 bg-white shadow-xs transition-all duration-150 hover:border-lav-300 hover:shadow-soft">
                      <h3 className="m-0">
                        <button
                          type="button"
                          onClick={() => setPlatformOpen((current) => ({ ...current, [group.platform]: !open }))}
                          aria-expanded={open}
                          aria-controls={open ? panelId : undefined}
                          className="offer-toggle flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-lav-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-lav-400"
                        >
                          <ListingArtwork artwork={group.items[0].artwork} name={group.platform} />
                          <span className="min-w-0 flex-1 break-words text-[0.9375rem] font-bold text-ink">{group.platform}</span>
                          <span className="shrink-0 rounded-full border border-lav-200/80 bg-lav-50 px-2.5 py-0.5 text-micro font-bold text-lav-800">
                            {group.items.length} {group.items.length === 1 ? "listing" : "listings"}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-lav-100/80 px-2.5 py-1 text-micro font-bold text-lav-700 transition-colors hover:bg-lav-200">
                            <span>{open ? "Hide" : "Show"}</span>
                            <svg className={`h-3 w-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M2.5 4.5L6 8L9.5 4.5" />
                            </svg>
                          </span>
                        </button>
                      </h3>
                      {open && (
                        <div id={panelId} className="border-t border-lav-100 bg-lav-50/20 p-3.5 sm:p-4.5">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                            {group.items.slice(0, limit).map((item) => <ServiceCard demo={demo} key={item.id} item={item} countryName={selectedCountry.name} />)}
                          </div>
                          {limit < group.items.length && (
                            <div className="mt-3.5 text-center">
                              <button
                                type="button"
                                onClick={() => setGroupVisible((current) => ({ ...current, [group.platform]: limit + PAGE_SIZE }))}
                                className="inline-flex items-center gap-2 rounded-full border border-lav-200 bg-white px-4 py-2 text-micro font-bold text-lav-800 shadow-xs transition-colors hover:border-lav-300 hover:bg-lav-50"
                              >
                                More {group.platform} <span className="text-ink-3">({group.items.length - limit} remaining)</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:mt-4 sm:grid-cols-2 sm:gap-3 xl:grid-cols-3">
                {filtered.slice(0, visible).map((item) => <ServiceCard demo={demo} key={item.id} item={item} countryName={selectedCountry.name} />)}
              </div>
            )}
            {filtered.length === 0 && !verificationPending && (!verificationUnavailable || filtering) && (
              <div className="rounded-2xl border border-dashed border-lav-200 bg-lav-50/30 p-8 text-center">
                <p className="text-[0.875rem] font-bold text-ink">
                  {verificationUnavailable ? "Matches cannot be confirmed while listings are unavailable"
                    : category === "verification" && !filtering ? `No SMS OTP verification listings were reported for ${selectedCountry.name}`
                    : category === "numbers" ? "No general plans or rentals match these filters"
                    : "No listings match these filters"}
                </p>
                <p className="mt-1 text-meta text-ink-2">{category === "verification" && !filtering
                  ? "Try another country or check back later. Availability can change."
                  : "Try another search, category or country. This doesn't indicate live availability."}</p>
                {category === "subscriptions" && !search && !digital.loading && <p className="mt-3 text-meta text-ink-2">No subscription listings have loaded for this selection. Try loading more catalogue pages or <Link href="/dashboard/support" className="font-semibold text-lav-700 underline">Ask about subscriptions</Link>. Availability depends on each product.</p>}
                {(search || tag !== "all") && <button type="button" onClick={() => { clearQuickSelection(); setTag("all"); }} className="mt-3 text-meta font-semibold text-lav-700 underline underline-offset-2">Clear filters</button>}
              </div>
            )}
            {!platformGroups && visible < filtered.length && (
              <div className="mt-5 text-center">
                <button type="button" onClick={() => setVisible((current) => current + PAGE_SIZE)} className="inline-flex items-center gap-2 rounded-full border border-lav-200 bg-white px-5 py-2.5 text-meta font-bold text-lav-800 shadow-xs transition-colors hover:border-lav-300 hover:bg-lav-50">Show more <span className="text-ink-3">({filtered.length - visible} remaining)</span></button>
              </div>
            )}
            {!hidden.includes("verification") && category === "numbers" && (tag === "all" || tag === "Single use") && <NumberAppOffers demo={demo}
              key={`${country}:${quickSelection?.key ?? ""}`}
              countryName={selectedCountry.name}
              countryCode={selectedCountry.code}
              feed={appFeed}
              pending={numberAppsPending}
              search={search}
              shortcutKey={quickSelection?.key ?? null}
              retryBlocked={liveState?.verificationRetryBlocked ?? false}
              onRetry={() => setLiveRevision((value) => value + 1)}
            />}

              {showDigital && digital.hasMore && <button type="button" disabled={digital.pageLoading || digital.loadingMore || digital.retryBlocked} onClick={digital.loadMore} className="mt-2 rounded-lg border border-line px-3 py-2 font-semibold disabled:opacity-50">{digital.loadingMore ? "Loading…" : "Load more digital listings"}</button>}
            {liveState && (liveState.pages.length > 0 || liveQuery) && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-meta text-ink-2">
                {liveState.pages.length > 0 && <p>More live listings are available.</p>}
                {liveState.pages.map(page => <button key={page.label} type="button" disabled={page.pending}
                  onClick={page.load} className="rounded-xl border border-line bg-white px-3 py-2 font-semibold text-lav-700 disabled:opacity-50">
                  {page.pending ? "Loading…" : `Load more: ${page.label}`}
                </button>)}
                {!quickSelection && search.trim() && !liveQuery && <button type="button" className="font-semibold text-lav-700 underline"
                  onClick={() => { setSubmittedSearch(search.trim()); setVisible(PAGE_SIZE); }}>Search all live listings</button>}
                {liveQuery && <button type="button" className="font-semibold text-lav-700 underline" onClick={clearQuickSelection}>Clear live search</button>}
              </div>
            )}
            {!phone && <p className="mt-5 border-t border-line pt-4 text-micro leading-relaxed text-ink-3">Stock means available inventory. Unknown stock is not the same as zero. Listings do not guarantee platform support or verified coverage.</p>}
          </section>
        </>
      )}
    </div>
  );
}
