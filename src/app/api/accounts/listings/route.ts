import { accountStockStatus } from "@/lib/services/accounts/stock";
import { guardCatalogue } from "@/lib/platform/catalogue-guard";
import { hiddenResponse, storefrontHidden } from "@/lib/services/storefront";
import { NextRequest, NextResponse } from "next/server";
import {
  labelId,
  listMarketplaceListings,
  MarketplaceError,
  type ListingQuery,
  type MarketplaceListing,
} from "@/lib/services/accounts/marketplace-suppliers";
import { isMarketplaceCatalogAvailable } from "@/lib/services/accounts/marketplace-suppliers";
import { isMarketplaceCheckoutConfigured } from "@/lib/services/accounts/marketplace-policy";
import { priceMarketplaceListing } from "@/lib/services/accounts/marketplace-pricing";
import { logger } from "@/lib/platform/logger";
import { SnapshotUnavailableError } from "@/lib/platform/shared-snapshot";
import { safeUnitCount } from "@/lib/services/service-units";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_SORTS = new Set(["sort_key", "total_price", "available_stock", "title"]);

/**
 * GET /api/accounts/listings?categoryId=&subcategoryId=&search=&sort=&direction=&page=
 *
 * Prices are computed server-side and wholesale costs stay server-side: the
 * client only ever receives Naira figures, so a tampered request cannot change
 * what a basket costs. Nothing in the response identifies where stock comes
 * from — `slug` is an opaque routing token and `category` is Pryva's own group
 * label.
 */
export async function GET(request: NextRequest) {
  const refusal = await guardCatalogue(request);
  if (refusal) return refusal;
  if ((await storefrontHidden()).includes("accounts")) return hiddenResponse();
  if (!isMarketplaceCatalogAvailable()) {
    return NextResponse.json({ configured: false, listings: [], meta: null }, { headers: { "Cache-Control": "no-store" } });
  }

  const params = request.nextUrl.searchParams;
  const toPositiveInt = (value: string | null): number | undefined => {
    if (!value) return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
  };

  const sortParam = params.get("sort") ?? "sort_key";
  const query: ListingQuery = {
    inStockOnly: params.get("inStock") === "true",
    categoryId: toPositiveInt(params.get("categoryId")),
    subcategoryId: toPositiveInt(params.get("subcategoryId")),
    search: params.get("search")?.trim().slice(0, 80) || undefined,
    sort: (ALLOWED_SORTS.has(sortParam) ? sortParam : "sort_key") as ListingQuery["sort"],
    direction: params.get("direction") === "desc" ? "desc" : "asc",
    page: toPositiveInt(params.get("page")) ?? 1,
  };

  try {
    const prices = new Map<string, Promise<Awaited<ReturnType<typeof priceMarketplaceListing>>>>();
    function priceFor(listing: MarketplaceListing) {
      let price = prices.get(listing.slug);
      if (!price) {
        price = priceMarketplaceListing({ unitPriceUsd: listing.priceUsd, quantity: 1,
          categoryTitle: listing.category ?? undefined, subcategoryTitle: listing.subcategory ?? undefined });
        prices.set(listing.slug, price);
      }
      return price;
    }
    const { listings, meta, partial, checkedAt, stale } = await listMarketplaceListings({ ...query,
      sellingPrice: async (listing) => (await priceFor(listing)).unitNgn,
    });

    const checkoutEnabled = isMarketplaceCheckoutConfigured();
    const priced = await Promise.all(
      listings.map(async (listing) => {
        const breakdown = await priceFor(listing);
        const inventory = accountStockStatus(listing);

        return {
          id: labelId(listing.slug),
          slug: listing.slug,
          title: listing.title,
          // A missing or malformed inventory figure is unknown, not zero.
          stock: safeUnitCount(listing.stock),
          sold: safeUnitCount(listing.sold),
          category: listing.browseGroup ?? listing.group,
          subcategory: listing.category,
          priceNgn: breakdown.unitNgn,
          warrantyDays: listing.warrantyDays,
          minQuantity: listing.minQuantity,
          maxQuantity: listing.maxQuantity,
          available: listing.available,
          fulfilment: listing.fulfilment,
          // API stock must cover the minimum basket; unknown is not buyable.
          purchasable: checkoutEnabled && breakdown.fxSource !== "fallback" && (inventory === "ready" || inventory === "lastBasket"),
        };
      }),
    );

    return NextResponse.json(
      { configured: true, listings: priced, meta, partial: !!partial, checkedAt, stale: !!stale },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof SnapshotUnavailableError) {
      return NextResponse.json(
        { error: "Listings are being refreshed. Please try again shortly.", code: "catalog_unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "10" } },
      );
    }
    if (error instanceof MarketplaceError) {
      logger.error("Marketplace listings failed", { code: error.code, status: error.status });
      const message =
        error.code === "rate_limit_exceeded"
          ? "The marketplace is busy. Please retry in a moment."
          : "Could not load listings. Please try again shortly.";
      return NextResponse.json({ error: message, code: error.code }, { status: error.status === 429 ? 429 : 502 });
    }
    logger.error("Marketplace listings crashed", { error });
    return NextResponse.json({ error: "Could not load listings" }, { status: 500 });
  }
}
