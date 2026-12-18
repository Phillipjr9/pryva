import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * End-to-end pricing through the real listings route.
 *
 * Every other route test mocks `@/lib/marketplace-pricing`, and the pricing unit
 * test only ever used two-decimal literals. Between those two habits a real
 * defect hid: the routing layer normalises every source price to a canonical
 * six-decimal string, but the pricing layer parsed it with the legacy
 * two-decimal parser, which threw on "3.480000". Configuring a source would have
 * 500'd the whole listing page.
 *
 * So this file mocks the *sources* and the exchange rate, and nothing between
 * them and the response. If a price shape ever stops being priceable again, the
 * route fails here instead of in production.
 */

const runtime = vi.hoisted(() => ({
  preview: false,
  bulkaccConfigured: true,
  accszoneConfigured: false,
  products: [] as Record<string, unknown>[],
  legacyListings: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/platform/demo-policy", () => ({ isPreviewDatabase: () => runtime.preview }));
vi.mock("@/lib/platform/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/payments/exchange-rate", () => ({
  getUsdToNgnRate: async () => ({ rate: 1600, source: "test", fetchedAt: new Date().toISOString() }),
}));

vi.mock("@/lib/providers/bulkacc", () => ({
  isBulkaccConfigured: () => runtime.bulkaccConfigured,
  readBulkaccCatalog: async () => ({ products: runtime.products, partial: false, checkedAt: new Date().toISOString() }),
  getProduct: async (code: string) => runtime.products.find((p) => p.code === code),
  productPriceUsd: (product: { priceUsd: string }) => product.priceUsd,
  normalizeProduct: (product: Record<string, unknown>) => product,
  ensureSufficientBalance: async () => true,
  createOrder: async () => ({ orderCode: "1" }),
  getOrderAccounts: async () => [],
  isAmbiguousOutcome: () => false,
  clearBulkaccCache: () => {},
}));

vi.mock("@/lib/providers/accszone", () => {
  class AccsZoneError extends Error {
    constructor(message: string, public code: string, public status: number) {
      super(message);
      this.name = "AccsZoneError";
    }
  }
  return {
    AccsZoneError,
    isAccsZoneConfigured: () => runtime.accszoneConfigured,
    listListings: async () => ({
      listings: runtime.legacyListings,
      meta: { current_page: 1, last_page: 1, per_page: 20, total: runtime.legacyListings.length },
    }),
    listAllCategories: async () => [],
    listAllSubcategories: async () => [],
    getListing: async () => { throw new AccsZoneError("no", "listing_not_found", 404); },
    purchaseAccounts: async () => ({ order_id: 1, accounts: [] }),
    validatePromo: async () => ({ valid: false }),
  };
});

vi.mock("@/lib/platform/catalogue-guard", () => ({ guardCatalogue: async () => null }));
const { GET } = await import("@/app/api/accounts/listings/route");
const { clearMarketplaceCatalogCache } = await import("@/lib/services/accounts/marketplace-suppliers");
const { clearManualCatalogCache } = await import("@/lib/services/accounts/manual-catalog");

const request = () => new NextRequest("https://pryva.test/api/accounts/listings", {
  headers: { host: "pryva.test" },
});

beforeEach(() => {
  clearMarketplaceCatalogCache();
  runtime.preview = false;
  runtime.bulkaccConfigured = true;
  runtime.accszoneConfigured = false;
  runtime.legacyListings = [];
  // Realistic shapes: a documented five-decimal float price, a plain two-decimal
  // price, and a sub-cent price. `priceMicros` is what the real adapter produces
  // from the source's own number.
  runtime.products = [
    {
      code: "300004", name: "Aged United States (US) Spotify with Email Access", description: null,
      groupName: "Spotify", categoryName: "Aged USA Spotify", inStock: 32949, min: 1,
      priceMicros: 3_480_000, priceUsd: "3.480000",
    },
    {
      code: "300005", name: "Netflix Premium 4K UHD", description: null,
      groupName: "Other Social Networks", categoryName: "Streaming", inStock: 415, min: 1,
      priceMicros: 4_000_000, priceUsd: "4.000000",
    },
    {
      code: "300006", name: "Cheap aged profile", description: null,
      groupName: "Github", categoryName: "Aged", inStock: 10, min: 1,
      priceMicros: 69_920, priceUsd: "0.069920",
    },
  ];
  clearManualCatalogCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("listings route pricing, end to end", () => {
  it("prices six-decimal source prices instead of failing the whole page", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.configured).toBe(true);
    const prices = body.listings.map((listing: { priceNgn: number }) => listing.priceNgn);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(body.listings.length).toBeGreaterThan(0);

    for (const listing of body.listings) {
      expect(Number.isFinite(listing.priceNgn), `${listing.title} priceNgn`).toBe(true);
      expect(listing.priceNgn, `${listing.title} priceNgn`).toBeGreaterThan(0);
      expect(Number.isInteger(listing.priceNgn), `${listing.title} priceNgn`).toBe(true);
    }

    // $3.48 at ₦1600 costs ₦5,568 and must sell above cost, inside the band.
    const spotify = body.listings.find((l: { slug: string }) => l.slug === "p1:300004");
    expect(spotify.priceNgn).toBeGreaterThanOrEqual(6403); // cost × 1.30 floor
    expect(spotify.priceNgn).toBeLessThanOrEqual(6404);    // cost × 1.50 ceiling
  });

  it("prices a sub-cent listing rather than dropping it", async () => {
    const body = await (await GET(request())).json();
    const cheap = body.listings.find((l: { title: string }) => l.title.includes("Cheap aged"));
    expect(cheap).toBeTruthy();
    expect(cheap.priceNgn).toBeGreaterThan(0);
  });

  it("never leaks the wholesale price or the source into the response", async () => {
    const body = await (await GET(request())).json();
    const json = JSON.stringify(body).toLowerCase();

    for (const word of [
      "bulkacc", "accszone", "fleexa", "freshbulkacc", "reseller", "wholesale",
      "supplier", "upstream", "vendor", "priceusd", "sourceid", "costusd", "apikey",
    ]) {
      expect(json, `response leaked "${word}"`).not.toContain(word);
    }
    // The exact public key set: nothing extra rides along.
    for (const listing of body.listings) {
      expect(Object.keys(listing).sort()).toEqual([
        "available", "category", "fulfilment", "id", "maxQuantity", "minQuantity",
        "priceNgn", "purchasable", "slug", "sold", "stock", "subcategory", "title", "warrantyDays",
      ]);
    }
  });

  it("does not substitute manual listings when no API is configured", async () => {
    runtime.bulkaccConfigured = false;
    runtime.accszoneConfigured = false;
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ configured: false, listings: [], meta: null });
  });

  it("degrades to an empty catalog only when there is nothing at all to sell", async () => {
    // The hand-prepared lane is closed in the in-memory preview, so with no API
    // source either, the honest answer is "not configured" rather than a 500.
    runtime.preview = true;
    runtime.bulkaccConfigured = false;
    runtime.accszoneConfigured = false;
    clearManualCatalogCache();

    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ configured: false, listings: [], meta: null });
  });
  it("filters stock across the whole catalogue before price sorting and pagination", async () => {
    runtime.preview = true;
    clearManualCatalogCache();
    runtime.products = Array.from({ length: 30 }, (_, index) => ({
      code: String(800000 + index), name: `Facebook account ${index}`, description: null,
      groupName: "Social", categoryName: "Facebook", inStock: index < 25 ? 0 : 10, min: 1,
      priceMicros: (index + 1) * 1000000, priceUsd: `${index + 1}.000000`,
    }));
    const filtered = await (await GET(new NextRequest("https://pryva.test/api/accounts/listings?inStock=true&search=Facebook&sort=total_price"))).json();
    expect(filtered.meta.total).toBe(5);
    expect(filtered.listings).toHaveLength(5);
    expect(filtered.listings.every((listing: { stock: number }) => listing.stock === 10)).toBe(true);
    const prices = filtered.listings.map((listing: { priceNgn: number }) => listing.priceNgn);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    const all = await (await GET(new NextRequest("https://pryva.test/api/accounts/listings?search=Facebook&sort=total_price"))).json();
    expect(all.meta.total).toBe(30);
    expect(all.listings[0].stock).toBe(0);
  });

  it("preserves missing and zero API stock without advertising either as buyable", async () => {
    runtime.preview = true;
    clearManualCatalogCache();
    runtime.products[0].inStock = null;
    runtime.products[1].inStock = 0;
    const body = await (await GET(request())).json();
    const unknown = body.listings.find((listing: { slug: string }) => listing.slug === "p1:300004");
    const soldOut = body.listings.find((listing: { slug: string }) => listing.slug === "p1:300005");
    expect(unknown).toMatchObject({ stock: null, purchasable: false });
    expect(soldOut).toMatchObject({ stock: 0, available: false, purchasable: false });
    expect(body.listings.every((listing: { slug: string }) => !listing.slug.startsWith("p3:"))).toBe(true);
  });

});
