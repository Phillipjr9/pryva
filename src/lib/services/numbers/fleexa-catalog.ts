import "server-only";
import { createHash } from "node:crypto";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { readSupplierCatalogue, supplierCatalogueKey } from "@/lib/platform/supplier-catalogue-snapshot";
import { CatalogueReadTimeout, withCatalogueReadTimeout } from "@/lib/platform/catalogue-read-timeout";
import { logger } from "@/lib/platform/logger";
import { isFundingFailure } from "@/lib/providers/types";
import { isFleexaConfigured, listFleexaEmailProducts, listFleexaRentAreas, getFleexaProxyCatalogue, type FleexaEmailProduct, type FleexaRentArea, type FleexaProxyPlan, type FleexaProxyCountry } from "@/lib/providers/fleexa";
import { priceFromCost, isPriceInBand } from "@/lib/services/pricing";
import { safeUnitCount } from "@/lib/services/service-units";
import { explorerCountry, type ExplorerItem } from "@/lib/services/service-explorer";
import { mailProviderBrand, mailProviderFaviconDomain } from "@/lib/services/numbers/mail-provider-marks";

export type SupplierSnapshot = {
  email: FleexaEmailProduct[];
  rentals: FleexaRentArea[];
  proxies?: FleexaProxyPlan[];
  proxyCountries?: FleexaProxyCountry[];
  partial: boolean;
  /**
   * Why this read is incomplete, when it is: "funding" means the account cannot
   * pay, so the gap will not close by itself; "outage" is transient. The hub
   * shows different copy for the two, and only offers a Retry for the second.
   */
  degraded: "funding" | "outage" | null;
  fetchedAt: string;
};

let cache: { expires: number; snapshot: SupplierSnapshot } | null = null;
let inFlight: Promise<SupplierSnapshot> | null = null;

// Longer than the 30-second shared cold-snapshot wait, shorter than the route's
// 45-second deadline. A stuck subfeed must not hide the other successful one.
const SOURCE_READ_TIMEOUT_MS = 35_000;
async function readSource<T>(source: "email" | "rentals" | "proxies", read: () => Promise<T>): Promise<T> {
  try {
    return await withCatalogueReadTimeout(read, SOURCE_READ_TIMEOUT_MS);
  } catch (error) {
    if (error instanceof CatalogueReadTimeout) logger.warn("Live catalogue subfeed timed out", { feed: "numbers", source });
    throw error;
  }
}

/** Share each source independently so one failed source never hides the other. */
export async function readSupplierSnapshot(refresh = false): Promise<SupplierSnapshot> {
  if (!isFleexaConfigured()) throw new Error("Supplier not configured");
  if (!persistentDatabaseConfigured()) return readLocalSupplierSnapshot(refresh);
  const shared = <T>(family: string, load: () => Promise<T>) => readSupplierCatalogue(
    supplierCatalogueKey(family, process.env.FLEEXA_API_KEY?.trim() ?? ""),
    async () => ({ rows: await load(), partial: false, degraded: null, fetchedAt: new Date().toISOString() }),
  );
  const [email, rentals, proxies] = await Promise.allSettled([
    readSource("email", () => shared("fleexa-email", listFleexaEmailProducts)),
    readSource("rentals", () => shared("fleexa-rentals", listFleexaRentAreas)),
    readSource("proxies", () => shared("fleexa-proxies", getFleexaProxyCatalogue)),
  ]);
  const values = [email, rentals].flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  if (!values.length) throw new Error("Supplier catalog unavailable");
  const partial = values.length < 2 || values.some(value => value.partial);
  const proxyCat = proxies.status === "fulfilled" ? proxies.value.rows : null;
  return {
    email: email.status === "fulfilled" ? email.value.rows : [],
    rentals: rentals.status === "fulfilled" ? rentals.value.rows : [],
    proxies: proxyCat?.plans,
    proxyCountries: proxyCat?.countries,
    partial, degraded: partial ? "outage" : null,
    fetchedAt: values.map(value => value.fetchedAt).sort()[0],
  };
}

/** Local coalescing for development and tests without a persistent database. */
async function readLocalSupplierSnapshot(refresh = false): Promise<SupplierSnapshot> {
  if (!isFleexaConfigured()) throw new Error("Supplier not configured");
  if (!refresh && cache && cache.expires > Date.now()) return cache.snapshot;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const [email, rentals, proxies] = await Promise.allSettled([
        readSource("email", listFleexaEmailProducts),
        readSource("rentals", listFleexaRentAreas),
        readSource("proxies", getFleexaProxyCatalogue),
      ]);
      const results = [email, rentals];
      const failures = results.filter((result) => result.status === "rejected");
      // An unfunded account is not an outage: preserve the refusal's own class so
      // the hub can say "restocking" instead of offering a Retry that cannot work.
      if (failures.length === results.length) {
        if (failures.every((failure) => isFundingFailure(failure.reason))) throw failures[0].reason;
        throw new Error("Supplier catalog unavailable");
      }
      const proxyCat = proxies.status === "fulfilled" ? proxies.value : null;
      const snapshot: SupplierSnapshot = {
        email: email.status === "fulfilled" ? email.value : [],
        rentals: rentals.status === "fulfilled" ? rentals.value : [],
        proxies: proxyCat?.plans,
        proxyCountries: proxyCat?.countries,
        partial: failures.length > 0,
        degraded: failures.length === 0 ? null : failures.every((failure) => isFundingFailure(failure.reason)) ? "funding" : "outage",
        fetchedAt: new Date().toISOString(),
      };
      cache = { snapshot, expires: Date.now() + 30_000 };
      return snapshot;
    } catch (error) {
      if (cache && Date.now() - Date.parse(cache.snapshot.fetchedAt) < 5 * 60_000) {
        const stale = { ...cache.snapshot, partial: true, degraded: "outage" as const };
        cache = { snapshot: stale, expires: Date.now() + 30_000 };
        return stale;
      }
      throw error;
    }
  })();
  try { return await inFlight; } finally { inFlight = null; }
}

function readable(value: string | null, max = 100): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f]/.test(result) || /fleexa/i.test(result)) return null;
  return result;
}

function matchesCountry(providerCountry: string | null, selectedCode: string): boolean {
  const country = explorerCountry(selectedCode);
  const value = readable(providerCountry)?.toLowerCase();
  if (!country || !value) return false;
  if (value === country.code || value === country.name.toLowerCase()) return true;
  // Unambiguous, commonly used alternatives, not inferred dialling codes.
  return (country.code === "gb" && value === "uk") || (country.code === "us" && (value === "usa" || value === "united states of america"));
}

function retail(cost: number | null, service: "numbers" | "proxies" = "numbers"): number | null {
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 1 || cost > 50_000_000) return null;
  const price = priceFromCost(Math.ceil(cost), { service }).priceNgn;
  return Number.isSafeInteger(price) && price > 0 && isPriceInBand(price, cost) ? price : null;
}

function itemId(kind: string, providerId: string, country: string): string {
  return `live-${kind}-${createHash("sha256").update(`${kind}\0${providerId}\0${country}`).digest("hex").slice(0, 20)}`;
}

/**
 * Only explicitly country-matching entries are displayed. Names, retail price
 * and counts are bounded; raw responses, supplier IDs/costs and credentials
 * never reach the browser. A listing is not a promise of stock or checkout.
 */
export function supplierItemsForCountry(snapshot: SupplierSnapshot, countryCode: string): ExplorerItem[] {
  const country = explorerCountry(countryCode);
  if (!country) return [];
  const items: ExplorerItem[] = [];
  const ids = new Set<string>();
  function add(item: ExplorerItem) { if (!ids.has(item.id)) { ids.add(item.id); items.push(item); } }

  for (const entry of snapshot.email) {
    const id = readable(entry.id, 120), name = readable(entry.name, 80) ?? readable(entry.domain, 80);
    if (!id || !name) continue;
    /*
     * The provider's OWN mark, looked up in one table rather than a chain of
     * `includes` calls, because the chain knew only six providers: GMX, iCloud,
     * Yandex, Tuta, mail.com, WEB.DE, QQ and Naver all fell through to the same
     * envelope glyph, so eight different products wore one logo.
     *
     * A non-provider entry can still name the service's own domain (the feed
     * includes sites like adobe.com and airbnb.com), so it uses that site's
     * published favicon before falling back to a neutral mailbox. That closes
     * the gap where every non-mail listing showed the same missing-logo glyph.
     * Neither path borrows another provider's logo.
     */
    const brand = mailProviderBrand(name, entry.domain);
    const faviconDomain = mailProviderFaviconDomain(name, entry.domain);
    const price = retail(entry.priceNgn, "numbers");
    const itemUid = itemId("email", id, "global");
    add({
      id: itemUid,
      category: "email",
      name,
      description: price ? "Paid Fleexa Email OTP verification inbox" : "Free temporary inbox",
      tag: price ? "Email OTP" : "Free",
      artwork: brand ? { kind: "brand", name: brand } : faviconDomain ? { kind: "site-favicon", domain: faviconDomain } : { kind: "unidentified-inbox" },
      source: "live",
      coverage: "not-country-specific",
      stock: safeUnitCount(entry.stock),
      myUnits: null,
      price,
      action: null,
    });
  }
  for (const entry of snapshot.rentals) {
    const id = readable(entry.id, 120);
    if (!id || !matchesCountry(entry.country, country.code)) continue;
    add({
      id: itemId("rent", id, country.code), category: "numbers", name: "Number rental", description: "Rental listing",
      tag: "Rental", artwork: { kind: "service", name: "numbers" }, source: "live", coverage: "catalog-country",
      stock: safeUnitCount(entry.stock), myUnits: null, price: retail(entry.pricePerMonthNgn, "numbers"), action: null,
    });
  }
  if (snapshot.proxies && snapshot.proxyCountries) {
    const matchingProxyCountry = snapshot.proxyCountries.find(
      (pc) => matchesCountry(pc.code, country.code) || matchesCountry(pc.name, country.code),
    );
    if (matchingProxyCountry) {
      for (const plan of snapshot.proxies) {
        const id = readable(plan.id, 120), name = readable(plan.label, 80);
        if (!id || !name) continue;
        const price = retail(plan.priceNgn, "proxies");
        add({
          id: itemId("proxy", `${id}-${matchingProxyCountry.code}`, country.code),
          category: "proxies",
          name: `${name} Residential Proxy`,
          description: `${matchingProxyCountry.name} · Clean rotating residential IPs (${plan.quantity} IP${plan.quantity === 1 ? "" : "s"})`,
          tag: "Proxy plan",
          artwork: { kind: "service", name: "proxies" },
          source: "live",
          coverage: "catalog-country",
          stock: safeUnitCount(plan.quantity),
          myUnits: null,
          price,
          action: {
            label: "Buy proxy",
            href: "/dashboard/proxies",
          },
        });
      }
    }
  }
  return items;
}
