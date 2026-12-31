import { otpRoute } from "@/lib/services/numbers/otp-route";
import "server-only";

import { createHash } from "node:crypto";
import {
  BitcallError,
  buyBitcallOtpActivation,
  getBitcallOtpActivation,
  isAmbiguousBitcallOutcome,
  isBitcallConfigured,
  listBitcallOtpCountryEntries,
  listBitcallOtpServices,
  type BitcallOtpCountryEntry,
  type BitcallOtpOffer,
} from "@/lib/providers/bitcall";
import {
  buyFiveSimActivation,
  FiveSimError,
  isFiveSimConfigured,
  listFiveSimProducts,
} from "@/lib/providers/fivesim";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { readSupplierCatalogue, supplierCatalogueKey } from "@/lib/platform/supplier-catalogue-snapshot";
import { buyFleexaSms6, buyFleexaSmsNumber, fleexaSms6Apps, FleexaError, isFleexaConfigured, listFleexaSmsServices, quoteFleexaSms4App } from "@/lib/providers/fleexa";
import { logger } from "@/lib/platform/logger";
import { otpAmountToNgn, supplierAmountWithRates, otpNgnRates, supplierNgnRates } from "@/lib/payments/supplier-currency";
import { EXPLORER_COUNTRIES } from "@/lib/content/explorer-countries";

/**
 * Supplier catalog adapters for number verification.
 *
 * Checkout uses a single configured route and revalidates the
 * app-specific selection against the live listing. A purchase with an ambiguous
 * response is never retried or substituted; `isAmbiguousOtpPurchase` errs toward
 * reconciliation when it cannot prove the provider refused the operation.
 */

export type OtpSupplierId = "fivesim" | "fleexa" | "bitcall";

export const OTP_SUPPLIERS: readonly OtpSupplierId[] = ["fivesim", "bitcall", "fleexa"] as const;

export type OtpOffer = {
  supplier: OtpSupplierId;
  /** fleexa: always the country code; bitcall: the opaque `serviceId`. */
  ref: string;
  /** Our two-letter country code, which fleexa needs alongside the app. */
  country: string;
  /** The app this pool is for, when the supplier names one. */
  app: string | null;
  /** Naira cost per number. Null means "unknown", which cannot be sold. */
  costNgn: number | null;
  pricingIssue?: "amount" | "currency" | "conversion";
  /** Numbers in stock, when the supplier reports it. */
  stock: number | null;
};

export type BoughtNumber = {
  supplier: OtpSupplierId;
  providerCostNgn: number | null;
  providerRequestId: string | null;
  number: string | null;
  code?: string | null;
  app: string | null;
  /** Provider-reported expiry, when it gives one the caller can trust. */
  expiresAt: string | null;
};

/**
 * How long a catalogue read may take before it is treated as "nothing on offer".
 *
 * Bitcall's OTP feed can legitimately take ~20 seconds for a cold multi-page walk when it is
 * serving a wider publish set or a slow region. This budget is deliberately
 * above the previous short value so a valid, slower read is not mistaken for a
 * dead feed and a customer-facing verification list disappears.
 */
const CATALOGUE_BUDGET_MS = 20_000;

/** Catalogues are read-only, so a stale answer is safe for a short while. */
const CATALOGUE_TTL_MS = 60_000;

function bitcallOtpIdentity(): string {
  return `${process.env.BITCALL_KEY_ID?.trim() ?? ""}\0${process.env.BITCALL_API_SECRET?.trim() ?? ""}`;
}

type CacheEntry = { at: number; offers: OtpOffer[]; };
const catalogueCache = new Map<string, CacheEntry>();
const catalogueReads = new Map<string, Promise<OtpOfferRead>>();
const latestCatalogueRead = new Map<string, number>();
let catalogueSequence = 0;
/** Per-instance cooldown after the gateway throttles a catalogue read. */
let bitcallCatalogueRetryAt = 0;
let countryCache: { at: number; entries: BitcallOtpCountryEntry[] } | null = null;
let countryRead: Promise<BitcallOtpCountryEntry[]> | null = null;

/** Read once so a typo in the environment cannot reshuffle diagnostics mid-request. */
const configuredOrder: OtpSupplierId[] = (() => {
  const raw = process.env.OTP_PROVIDER_ORDER?.trim();
  if (!raw) return [...OTP_SUPPLIERS];
  const parsed = raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry): entry is OtpSupplierId => (OTP_SUPPLIERS as readonly string[]).includes(entry));
  // Anything left that was not named keeps its default place, so a partial list
  // reorders rather than silently removing a supplier.
  return [...new Set([...parsed, ...OTP_SUPPLIERS])];
})();

/** Supplier names in the order they should be probed. Exported for diagnostics. */
export function otpSupplierOrder(): OtpSupplierId[] {
  return [...configuredOrder];
}

export function otpSupplierConfigured(supplier: OtpSupplierId): boolean {
  if (supplier === "fivesim") return isFiveSimConfigured();
  if (supplier === "bitcall") return isBitcallConfigured();
  return isFleexaConfigured();
}

/** Canonicalise country codes and common provider spellings to the ISO codes we sell. */
export function normalizeCountryCode(value: string | null): string | null {
  const raw = value?.trim();
  if (!raw) return null;

  const lower = raw.toLowerCase();
  const aliases: Record<string, string> = {
    ng: "ng",
    nigeria: "ng",
    us: "us",
    usa: "us",
    "united states": "us",
    "united states of america": "us",
    gb: "gb",
    uk: "gb",
    "great britain": "gb",
    "united kingdom": "gb",
    ca: "ca",
    canada: "ca",
    de: "de",
    germany: "de",
    deutschland: "de",
    gh: "gh",
    ghana: "gh",
  };

  const direct = aliases[lower] ?? aliases[lower.replace(/[^a-z]/g, "")];
  if (direct) return direct;

  const compact = lower.replace(/[^a-z]/g, "");
  return compact.length === 2 ? compact : null;
}

/** A supplier country label matches our two-letter code, or the usual spellings. */
export function matchesCountry(value: string | null, code: string, regionName: string): boolean {
  const candidate = normalizeCountryCode(value);
  const target = normalizeCountryCode(code);
  const region = normalizeCountryCode(regionName);

  if (!candidate || !target) return false;
  return candidate === target || (region !== null && candidate === region);
}

function readableApp(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length > 80) return null;
  if (/bitcall|fleexa/i.test(cleaned)) return null;
  return cleaned;
}

/**
 * Within one supplier: in-stock first, then cheapest. A supplier's own rows are
 * interchangeable, so this is pure value ordering. Cross-provider comparisons
 * are retained for operator diagnostics only; checkout never combines providers.
 */
function rankWithinSupplier(offers: OtpOffer[]): OtpOffer[] {
  const stocked = (offer: OtpOffer) => (offer.stock === null ? 1 : offer.stock > 0 ? 0 : 2);
  return [...offers].sort(
    (a, b) =>
      stocked(a) - stocked(b) ||
      (a.costNgn ?? Number.MAX_SAFE_INTEGER) - (b.costNgn ?? Number.MAX_SAFE_INTEGER),
  );
}

/**
 * Cheapest first across suppliers for read-only diagnostics. Checkout does not
 * use this merged order: single-use OTP purchases resolve one route only.
 * An offer whose cost is unknown sorts last because it cannot be sold — it may
 * still be listed in operator diagnostics as covered but unpriced.
 */
function rankByCost(offers: OtpOffer[]): OtpOffer[] {
  const stocked = (offer: OtpOffer) => (offer.stock === null ? 1 : offer.stock > 0 ? 0 : 2);
  return [...offers].sort(
    (a, b) =>
      (a.costNgn ?? Number.MAX_SAFE_INTEGER) - (b.costNgn ?? Number.MAX_SAFE_INTEGER) ||
      configuredOrder.indexOf(a.supplier) - configuredOrder.indexOf(b.supplier) ||
      stocked(a) - stocked(b),
  );
}

/** Reject and cancel the provider walk when the overall catalogue budget ends. */
function withBudget<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`catalogue read exceeded ${ms}ms`));
    }, ms);
    Promise.resolve().then(() => work(controller.signal)).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); controller.abort(); reject(error); },
    );
  });
}

async function fivesimOffers(country: string, regionName: string, signal?: AbortSignal): Promise<OtpOffer[]> {
  if (!isFiveSimConfigured()) return [];
  const products = await listFiveSimProducts(country, { signal });
  return products.flatMap((product) => {
    const app = readableApp(product.name);
    return app
      ? [
          {
            supplier: "fivesim" as const,
            country,
            ref: `fivesim:${product.name}`,
            app,
            costNgn: product.costNgn,
            stock: product.quantity > 0 ? product.quantity : null,
          },
        ]
      : [];
  });
}

/** Reads one supplier's catalogue. Throws when it cannot be read. */
async function fetchOffers(
  supplier: OtpSupplierId, country: string, regionName: string, signal?: AbortSignal, refresh = false, freshCountry = false,
): Promise<{ offers: OtpOffer[]; partial: boolean }> {
  if (supplier === "fivesim") {
    return { offers: await fivesimOffers(country, regionName, signal), partial: false };
  }
  return supplier === "fleexa"
    ? { offers: await fleexaOffers(country, regionName, freshCountry, signal), partial: false }
    : bitcallOffers(country, regionName, signal, refresh);
}

function mergeOtpOffer(existing: OtpOffer, next: OtpOffer): OtpOffer {
  return {
    ...existing,
    app: existing.app ?? next.app,
    costNgn:
      existing.costNgn === null ? next.costNgn :
      next.costNgn === null ? existing.costNgn :
      Math.min(existing.costNgn, next.costNgn),
    stock:
      existing.stock === null || next.stock === null ? null :
      existing.stock + next.stock,
  };
}

async function fleexaOffers(country: string, regionName: string, freshCountry: boolean, signal?: AbortSignal): Promise<OtpOffer[]> {
  if (!isFleexaConfigured()) return [];
  if (otpRoute() === "fleexa") {
    const rows = await fleexaSms6Apps(country, { freshCountry, signal });
    if (rows.length > 0) {
      return rows.flatMap(({ ref, name, costNgn, stock }) => {
        const app = readableApp(name);
        return app ? [{ supplier: "fleexa" as const, country, ref, app, costNgn, stock }] : [];
      });
    }
  }
  const services = await listFleexaSmsServices();
  const offersByKey = new Map<string, OtpOffer>();
  for (const service of services) {
    if (!matchesCountry(service.country, country, regionName)) continue;
    const app = readableApp(service.name);
    const key = app ?? country;
    let costNgn = service.priceNgn;
    if (costNgn === null && (service.id || service.name)) {
      costNgn = await quoteFleexaSms4App(service.id ?? service.name ?? "").catch(() => null);
    }
    const next: OtpOffer = {
      supplier: "fleexa",
      ref: service.id ? `sms4:${service.id}` : country,
      country,
      app,
      costNgn,
      stock: service.stock,
    };
    const existing = offersByKey.get(key);
    offersByKey.set(key, existing ? mergeOtpOffer(existing, next) : next);
  }
  return [...offersByKey.values()];
}

async function fetchBitcallCountriesRaw(): Promise<BitcallOtpCountryEntry[]> {
  return listBitcallOtpCountryEntries({ signal: AbortSignal.timeout(CATALOGUE_BUDGET_MS) });
}

/** Per-instance coalescing; in production also shared across instances. */
async function readLocalBitcallCountries(refresh: boolean): Promise<BitcallOtpCountryEntry[]> {
  if (!refresh && countryCache && Date.now() - countryCache.at < CATALOGUE_TTL_MS) {
    return countryCache.entries;
  }
  if (countryRead) return countryRead;
  // The country walk has its own deadline: one caller timing out must not abort
  // the same shared read for a different country. A caller whose own budget
  // expires still cannot start any subsequent service requests.
  let current: Promise<BitcallOtpCountryEntry[]>;
  current = fetchBitcallCountriesRaw()
    .then((entries) => {
      if (countryRead === current) countryCache = { at: Date.now(), entries };
      return entries;
    })
    .finally(() => { if (countryRead === current) countryRead = null; });
  countryRead = current;
  return current;
}

/** A shared cold read avoids re-fetching the country list for every destination. */
export async function bitcallCountries(refresh: boolean): Promise<BitcallOtpCountryEntry[]> {
  if (!persistentDatabaseConfigured()) return readLocalBitcallCountries(refresh);
  const key = supplierCatalogueKey("bitcall-otp-countries", bitcallOtpIdentity());
  // Countries are a stable directory; they change slower than offers and are
  // needed for every country lookup. Share them so a cold instance does not
  // re-walk the whole directory per destination.
  // Never restart a failed shared crawl locally: that would bypass the
  // cross-instance cooldown and issue a second call for each destination.
  const snapshot = await readSupplierCatalogue(
    key,
    async () => {
      const entries = await fetchBitcallCountriesRaw();
      return { entries, fetchedAt: new Date().toISOString(), partial: false, degraded: null };
    },
    10 * 60_000,
    5 * 60_000,
  );
  return snapshot.entries;
}

/** Recognize the provider's published ISO-like code, not an opaque offer ID. */
function bitcallCountryIso(value: string | null): string | null {
  const match = value?.trim().match(/^([a-z]{2}|usa)(?:[_-]\d+)?$/i);
  return match ? normalizeCountryCode(match[1]) : null;
}

function countryName(value: string | null): string | null {
  // Parentheses can distinguish real destinations (e.g. the two Congos or
  // Virgin Islands), so strip only the documented virtual qualifier and the
  // ISO directory's trailing article—not arbitrary geographic qualifiers.
  return value?.replace(/\s*\((?:virtual|the)\)\s*$/i, "").trim() || null;
}

const bitcallCountryNames = new Map(EXPLORER_COUNTRIES.map((entry) => [entry.name.toLocaleLowerCase(), entry.code]));
function bitcallCountryNameIso(name: string | null): string | null {
  return name && !/\d/.test(name)
    ? normalizeCountryCode(name) ?? bitcallCountryNames.get(name.toLocaleLowerCase()) ?? null
    : null;
}

export function bitcallDeclaredCountryMatches(value: string, country: string, regionName: string): boolean {
  const target = normalizeCountryCode(country);
  const named = countryName(value);
  const actual = bitcallCountryIso(value) ?? bitcallCountryNameIso(named);
  if (actual) return actual === target;
  return !!named && !/\d/.test(named) && named.toLocaleLowerCase() === regionName.trim().toLocaleLowerCase();
}

/** Never build a provider country identifier: send back only one it published. */
function bitcallCodesForCountry(entries: BitcallOtpCountryEntry[], country: string, regionName: string): { codes: string[]; partial: boolean } {
  const target = normalizeCountryCode(country);
  if (!target) return { codes: [], partial: false };
  const codes = new Set<string>();
  let partial = false;
  for (const entry of entries) {
    const code = entry.countryCode?.trim();
    if (!code || code.length > 100) continue;
    const byCode = bitcallCountryIso(code);
    const name = countryName(entry.name);
    const byName = bitcallCountryNameIso(name);
    const namedTarget = byName === target || (!!name && name.toLocaleLowerCase() === regionName.trim().toLocaleLowerCase());
    if (byCode && byName && byCode !== byName && (byCode === target || byName === target)) {
      // Log only recognized ISO codes, not raw supplier-controlled text.
      logger.warn("Conflicting OTP country metadata", { requested: target, codeCountry: byCode, nameCountry: byName });
      partial = true;
      continue;
    }
    if (byCode === target || (!byCode && namedTarget)) codes.add(code);
  }
  // A malformed upstream response must not turn a single browse into an
  // unbounded fan-out; never silently present a truncated read as complete.
  if (codes.size > 10) throw new BitcallError("Too many OTP country filters", 502, "CATALOGUE_INCOMPLETE");
  return { codes: [...codes], partial };
}

async function bitcallOffers(country: string, regionName: string, signal?: AbortSignal, refresh = false): Promise<{ offers: OtpOffer[]; partial: boolean }> {
  if (!isBitcallConfigured()) return { offers: [], partial: false };
  if (bitcallCatalogueRetryAt > Date.now()) {
    throw new BitcallError("OTP catalogue is cooling down", 429, "LOCAL_RATE_BUDGET", null, [],
      Math.ceil((bitcallCatalogueRetryAt - Date.now()) / 1000));
  }

  const countries = await bitcallCountries(refresh);
  if (signal?.aborted) throw new BitcallError("OTP catalogue read expired", 502, "CATALOGUE_INCOMPLETE");
  const { codes, partial } = bitcallCodesForCountry(countries, country, regionName);
  const seen = new Map<string, { app: string | null; entry: BitcallOtpOffer }>();

  // The documented country_code filter makes each pool in the response an
  // offer for that country even when the service row has no country field.
  // Reject explicit contradictory country metadata instead of masking it with
  // the requested code. A later exact-offer read verifies country at checkout.
  for (let start = 0; start < codes.length; start += 2) {
    if (signal?.aborted) throw new BitcallError("OTP catalogue read expired", 502, "CATALOGUE_INCOMPLETE");
    const pages = await Promise.all(codes.slice(start, start + 2).map((countryCode) =>
      listBitcallOtpServices({ countryCode }, { signal }),
    ));
    for (const services of pages) for (const service of services) {
      const serviceCountries = [service.countryCode, ...(service.declaredCountries ?? [])].filter((value): value is string => !!value);
      if (serviceCountries.some((value) => !bitcallDeclaredCountryMatches(value, country, regionName))) {
        throw new BitcallError("Conflicting OTP service country", 502, "SERVICE_RESPONSE_INVALID");
      }
      const app = readableApp(service.name);
      for (const entry of service.offers) {
        const offerCountries = [entry.countryCode, ...(entry.declaredCountries ?? [])].filter((value): value is string => !!value);
        if (offerCountries.some((value) => !bitcallDeclaredCountryMatches(value, country, regionName))) {
          throw new BitcallError("Conflicting OTP offer country", 502, "SERVICE_RESPONSE_INVALID");
        }
        if (!entry.serviceId) continue;
        const previous = seen.get(entry.serviceId);
        if (previous) {
          if (previous.app !== app || previous.entry.price !== entry.price ||
              previous.entry.currency !== entry.currency || previous.entry.availableCount !== entry.availableCount) {
            throw new BitcallError("Conflicting OTP offer data", 502, "SERVICE_RESPONSE_INVALID");
          }
          continue;
        }
        seen.set(entry.serviceId, { app, entry });
      }
    }
  }

  // Bitcall settles in the account's reported currency. Unlike some other
  // suppliers, an absent currency is not evidence of USD and cannot be sold.
  const rates = await otpNgnRates([...seen.values()].flatMap(({ entry }) =>
    entry.currency && entry.price !== null && entry.price > 0 ? [entry.currency] : [],
  ));
  const offers = [...seen.entries()].map(([ref, { app, entry }]) => {
    const costNgn = entry.currency && rates.get(entry.currency) != null
      ? supplierAmountWithRates(entry.price, entry.currency, rates) : null;
    const pricingIssue: OtpOffer["pricingIssue"] = entry.price === null || entry.price <= 0 ? "amount"
      : !entry.currency ? "currency" : costNgn === null ? "conversion" : undefined;
    return {
    supplier: "bitcall" as const,
    ref,
    country,
    app,
    costNgn,
    ...(pricingIssue ? { pricingIssue } : {}),
    stock: entry.availableCount,
    };
  });
  return { offers, partial };
}

/**
 * Merge configured provider catalogs for read-only operator diagnostics.
 *
 * This is deliberately not used by customer checkout. Order is cheapest first,
 * with ties by configured diagnostic order; an offer whose cost is unknown sorts
 * last so operators can distinguish unpriced coverage from no coverage.
 */
export async function otpOffersFor(
  country: string,
  regionName: string,
  options: { app?: string | null; budgetMs?: number } = {},
): Promise<OtpOffer[]> {
  const [all, wanted] = [
    await Promise.all(
      OTP_SUPPLIERS.map((supplier) =>
        otpOffersForSupplier(supplier, country, regionName, options.budgetMs ?? CATALOGUE_BUDGET_MS)),
    ),
    options.app?.trim().toLowerCase() || null,
  ] as const;

  return rankByCost(all.flat().filter((offer) => !wanted || offer.app?.toLowerCase() === wanted));
}

/** Forget cached catalogues. Exported so a test can prove a fresh read happens. */
export function clearOtpCatalogueCache(): void {
  catalogueCache.clear();
  catalogueReads.clear();
  latestCatalogueRead.clear();
  countryCache = null;
  countryRead = null;
  bitcallCatalogueRetryAt = 0;
}

/**
 * One supplier's offers for a country, best first. Customer OTP checkout calls
 * this with `bitcall`; the second adapter remains available for diagnostics and
 * the separate Fleexa rental service.
 */
export type OtpOfferRead = {
  offers: OtpOffer[];
  errorCode: string | null;
  partial?: boolean;
  degraded?: "funding" | "outage" | null;
  stale?: boolean;
  /** When this catalogue was actually read, including when a cache is reused. */
  fetchedAt?: string | null;
  /** Seconds until another supplier catalogue read is appropriate, if throttled. */
  retryAfterSeconds?: number | null;
};

/** A stable opaque id for a live listing; the provider's service reference stays server-side. */
export function otpOfferPublicId(country: string, ref: string, app: string | null): string {
  return `otp-${createHash("sha256").update(`${country.toLowerCase()}\0${ref}\0${app ?? ""}`).digest("hex").slice(0, 24)}`;
}

/** Read one supplier's offers while preserving a safe error code for storefront status. */
async function readLocalOtpOffersForSupplier(
  supplier: OtpSupplierId,
  country: string,
  regionName: string,
  budgetMs: number = CATALOGUE_BUDGET_MS,
  refresh = false,
  freshCountry = false,
): Promise<OtpOfferRead> {
  const key = `${supplier}:${country}`;
  const cached = catalogueCache.get(key);
  if (!refresh && cached && Date.now() - cached.at < CATALOGUE_TTL_MS) return {
    offers: cached.offers, errorCode: null, partial: false, degraded: null, stale: false,
    fetchedAt: new Date(cached.at).toISOString(),
  };

  // Share only ordinary browsing reads with the same deadline. Checkout refreshes
  // always start a fresh read and never attach to an older browse in flight.
  const pendingKey = `${key}:${budgetMs}`;
  const pending = !refresh ? catalogueReads.get(pendingKey) : undefined;
  if (pending) return pending;
  const sequence = ++catalogueSequence;
  latestCatalogueRead.set(key, sequence);

  const load = async (): Promise<OtpOfferRead> => {
    try {
      const result = await withBudget((signal) => fetchOffers(supplier, country, regionName, signal, refresh, freshCountry), budgetMs);
      const offers = rankWithinSupplier(result.offers);
      const at = Date.now();
      // An older request, or one started before cache invalidation, must not
      // overwrite a later checkout/refresh result.
      if (!result.partial && latestCatalogueRead.get(key) === sequence) catalogueCache.set(key, { at, offers });
      // Fail checkout closed on a partial directory; browsing can still show the
      // unambiguous offers with a clear incomplete flag.
      return { offers, errorCode: result.partial ? "SERVICE_RESPONSE_INVALID" : null, partial: result.partial,
        degraded: result.partial ? "outage" : null, stale: false, fetchedAt: new Date(at).toISOString() };
    } catch (error) {
      const retryAfterSeconds = bitcallCatalogueCooldown(error);
      const stale = cached && Date.now() - cached.at < CATALOGUE_TTL_MS * 3 ? cached.offers : null;
      if (stale && stale.length > 0) {
        logger.warn("Using stale number catalogue after a transient outage", {
          supplier,
          country,
          staleOffers: stale.length,
          error: error instanceof Error ? error.message : String(error),
        });
        return { offers: stale, errorCode: errorCodeOf(error), partial: true, degraded: "outage", stale: true,
          fetchedAt: new Date(cached!.at).toISOString(), retryAfterSeconds };
      }
      logger.warn("Number catalogue unavailable", {
        supplier,
        error: error instanceof Error ? error.message : String(error),
      });
      return { offers: [], errorCode: errorCodeOf(error), partial: false, degraded: "outage", retryAfterSeconds };
    }
  };
  const current = load().finally(() => {
    if (catalogueReads.get(pendingKey) === current) catalogueReads.delete(pendingKey);
  });
  if (!refresh) catalogueReads.set(pendingKey, current);
  return current;
}

export async function readOtpOffersForSupplier(
  supplier: OtpSupplierId,
  country: string,
  regionName: string,
  budgetMs: number = CATALOGUE_BUDGET_MS,
  refresh: boolean | "checkout" = false,
): Promise<OtpOfferRead> {
  if (!otpSupplierConfigured(supplier)) return { offers: [], errorCode: "NOT_CONFIGURED" };
  if (refresh === "checkout") return readLocalOtpOffersForSupplier(supplier, country, regionName, budgetMs, true, true);
  if (!persistentDatabaseConfigured()) return readLocalOtpOffersForSupplier(supplier, country, regionName, budgetMs, refresh);

  // Cross-instance shared catalogue: one supplier walk per country per
  // credential scope, not one per shopper per instance. A partial or failed
  // walk never replaces a good complete value — the previous snapshot stays
  // visible marked stale.
  const sharedKey = supplier === "fivesim"
    ? supplierCatalogueKey(`fivesim-otp:${country.toLowerCase()}`, process.env.FIVESIM_API_KEY ?? "")
    : supplier === "fleexa"
    ? supplierCatalogueKey(`fleexa-sms6:${country.toLowerCase()}`, process.env.FLEEXA_API_KEY ?? "")
    : supplierCatalogueKey(`bitcall-otp:${country.toLowerCase()}`, bitcallOtpIdentity());
  try {
    const snapshot = await readSupplierCatalogue(
      sharedKey,
      async () => {
        const result = await withBudget((signal) => fetchOffers(supplier, country, regionName, signal, true), budgetMs);
        return { offers: rankWithinSupplier(result.offers), fetchedAt: new Date().toISOString(), partial: result.partial, degraded: null };
      },
      5 * 60_000,
    );
    // Keep local cache coherent for checkout paths that bypass shared (e.g. tests).
    const at = Date.parse(snapshot.fetchedAt);
    if (Number.isFinite(at)) catalogueCache.set(`${supplier}:${country}`, { at, offers: snapshot.offers });
    return {
      offers: snapshot.offers,
      errorCode: null,
      partial: snapshot.partial,
      degraded: snapshot.degraded,
      stale: snapshot.partial,
      fetchedAt: snapshot.fetchedAt,
    };
  } catch (error) {
    const retryAfterSeconds = bitcallCatalogueCooldown(error);
    // Funding failure is actionable (restocking vs outage) and must not be
    // hidden behind stale data.
    const funding = (() => {
      try { return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "INSUFFICIENT_BALANCE"); } catch { return false; }
    })();
    if (funding) {
      return { offers: [], errorCode: errorCodeOf(error), partial: false, degraded: "funding", retryAfterSeconds };
    }
    // For transient outages, try the local stale window before giving up.
    const cached = catalogueCache.get(`${supplier}:${country}`);
    const stale = cached && Date.now() - cached.at < CATALOGUE_TTL_MS * 3 ? cached.offers : null;
    if (stale && stale.length > 0) {
      return { offers: stale, errorCode: errorCodeOf(error), partial: true, degraded: "outage", stale: true, fetchedAt: new Date(cached!.at).toISOString(), retryAfterSeconds };
    }
    return { offers: [], errorCode: errorCodeOf(error), partial: false, degraded: "outage", retryAfterSeconds };
  }
}

export async function otpOffersForSupplier(
  supplier: OtpSupplierId,
  country: string,
  regionName: string,
  budgetMs: number = CATALOGUE_BUDGET_MS,
): Promise<OtpOffer[]> {
  return (await readOtpOffersForSupplier(supplier, country, regionName, budgetMs)).offers;
}

/**
 * Why a supplier has nothing, for the operator dashboard. Read-only: it makes no
 * buy call. Only the error's *code* is reported — never its message, which can
 * carry an upstream body, and never the credential.
 */
export async function otpSupplierProbe(
  supplier: OtpSupplierId,
  country: string,
  regionName: string,
): Promise<{ offers: OtpOffer[]; errorCode: string | null }> {
  if (!otpSupplierConfigured(supplier)) return { offers: [], errorCode: "NOT_CONFIGURED" };
  try {
    const result = await withBudget((signal) => fetchOffers(supplier, country, regionName, signal, true), CATALOGUE_BUDGET_MS);
    return { offers: rankWithinSupplier(result.offers), errorCode: result.partial ? "SERVICE_RESPONSE_INVALID" : null };
  } catch (error) {
    bitcallCatalogueCooldown(error);
    return { offers: [], errorCode: errorCodeOf(error) };
  }
}

/** Do not hammer a shared account after a 429, even from another local caller. */
function bitcallCatalogueCooldown(error: unknown): number | null {
  if (!(error instanceof BitcallError) || !["RATE_LIMITED", "LOCAL_RATE_BUDGET"].includes(error.code)) return null;
  const seconds = error.retryAfterSeconds !== null && Number.isSafeInteger(error.retryAfterSeconds) && error.retryAfterSeconds >= 0
    ? Math.max(1, error.retryAfterSeconds) : 60;
  if (error.code === "RATE_LIMITED") {
    bitcallCatalogueRetryAt = Math.max(bitcallCatalogueRetryAt, Math.min(Number.MAX_SAFE_INTEGER, Date.now() + seconds * 1000));
  }
  return seconds;
}

function errorCodeOf(error: unknown): string {
  if (error instanceof FiveSimError) return error.code ?? "FIVESIM_ERROR";
  if (error instanceof FleexaError) return error.code ?? "UPSTREAM_ERROR";
  if (error instanceof BitcallError) return error.code ?? "BIT_CALL_ERROR";
  const name = error instanceof Error ? error.name : "";
  // A type name is not a message and cannot carry a response body, so it is the
  // most specific safe thing to report. A plain `Error` says nothing at all.
  if (!name || name === "Error") return "UNKNOWN_ERROR";
  return `${name.replace(/Error$/, "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}_ERROR`;
}

/** Buy one offer. Every call here spends real supplier balance. */
export async function buyOtpNumber(
  offer: OtpOffer,
  onAccepted?: (providerRequestId: string) => Promise<void> | void,
): Promise<BoughtNumber> {
  if (offer.supplier !== otpRoute()) throw new FleexaError("Route paused", 409, "SERVICE_UNAVAILABLE");
  if (offer.supplier === "fivesim") {
    const product = offer.ref.replace(/^fivesim:/, "");
    const order = await buyFiveSimActivation(offer.country, product, "any", {
      onAccepted: (id) => onAccepted?.(`fivesim:${id}`),
    });
    const rates = await supplierNgnRates(["RUB"]);
    const costNgn = supplierAmountWithRates(order.priceRub, "RUB", rates) ?? offer.costNgn;
    const firstCode = order.sms.length > 0 ? (order.sms[0].code ?? order.sms[0].text) : null;
    return {
      supplier: "fivesim",
      providerCostNgn: costNgn,
      providerRequestId: `fivesim:${order.id}`,
      number: order.phone,
      code: firstCode,
      app: offer.app,
      expiresAt: order.expiresAt,
    };
  }
  if (offer.supplier === "fleexa" && offer.ref.startsWith("sms6:")) {
    const order = await buyFleexaSms6(offer.ref, onAccepted);
    return { supplier: "fleexa", providerCostNgn: order.priceNgn ?? offer.costNgn, providerRequestId: order.requestId,
      number: order.number, code: order.code, app: offer.app, expiresAt: order.expiresAt };
  }
  if (offer.supplier === "fleexa") {
    const app = offer.ref.startsWith("sms4:") ? offer.ref.slice(5) : (offer.app ?? offer.ref);
    const order = await buyFleexaSmsNumber({ app, country: offer.country });
    if (order.requestId) await onAccepted?.(order.requestId);
    return {
      supplier: "fleexa",
      providerCostNgn: order.priceNgn ?? offer.costNgn,
      providerRequestId: order.requestId,
      number: order.number,
      code: null,
      app: offer.app,
      expiresAt: order.expiresAt,
    };
  }

  const receipt = await buyBitcallOtpActivation(offer.ref);
  const id = receipt.activationId;
  if (id) await onAccepted?.(id);
  let activation = receipt;
  // The paid POST can acknowledge allocation before the number is ready.
  // Poll only its exact ID; never create another activation or guess from history.
  const deadline = Date.now() + 6000;
  for (const delay of [0, 500, 1000, 1500]) {
    if (!id || activation.phoneNumber || ["expired", "cancelled", "refunded"].includes(activation.status)) break;
    if (activation.serviceId && activation.serviceId !== offer.ref) break;
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const current = await getBitcallOtpActivation(id, AbortSignal.timeout(remaining));
    if (current.activationId !== id) throw new Error("Mismatched activation receipt");
    activation = current;
  }
  if ((activation.serviceId && activation.serviceId !== offer.ref) ||
      ["expired", "cancelled", "refunded"].includes(activation.status)) {
    throw new Error("Activation cannot be delivered");
  }
  const charge = activation.price != null ? activation : receipt;
  return {
    supplier: "bitcall",
    providerCostNgn: charge.price != null ? await otpAmountToNgn(charge.price, charge.currency) : offer.costNgn,
    providerRequestId: activation.activationId,
    number: activation.phoneNumber,
    code: activation.code ?? receipt.code ?? null,
    app: offer.app,
    // This gateway reports no expiry on the activation itself; the caller uses
    // its own delivery window instead of inventing one.
    expiresAt: null,
  };
}

/**
 * Did this failure possibly buy a number?
 *
 * Answering "yes" (or "don't know") ends the search. Answering "no" — the two
 * "not executed" codes — lets the caller try the next supplier. Anything
 * unrecognised is treated as ambiguous: the cost of one failed order is a
 * retry, and the cost of a wrong retry is two numbers for one customer.
 */
export function isAmbiguousOtpPurchase(error: unknown): boolean {
  if (error instanceof FleexaError) {
    // A definitive refusal means the purchase did not execute and there is no
    // second supplier to try. The ambiguous cases are limited to missing
    // confirmation from a live provider call, not an explicit decline.
    const definitive = new Set([
      "INSUFFICIENT_BALANCE",
      "NO_API_KEY",
      "INVALID_BASE_URL",
      "RATE_LIMIT_UNAVAILABLE",
      "RATE_LIMITED",
      "LOCAL_RATE_BUDGET",
      "STALE_CATALOG",
      "OTP_PROVIDER_REFUSED",
      "SERVICE_UNAVAILABLE",
      "COST_UNKNOWN",
      "UNPROFITABLE",
      "OTP_OFFER_STALE",
      "OTP_CONFIRMATION_UNAVAILABLE",
      "INVALID_OTP_SELECTION",
      "OTP_CLAIM_REQUIRED",
    ]);
    return !definitive.has(error.code ?? "");
  }
  if (error instanceof Error && error.name === "BitcallError") return isAmbiguousBitcallOutcome(error);
  // A thrown non-provider value is a bug, not a receipt: assume the worst.
  return true;
}
