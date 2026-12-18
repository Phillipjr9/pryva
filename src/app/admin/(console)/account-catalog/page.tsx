import { requireAdmin } from "@/lib/identity/auth";
import { listProducts, probeCatalog } from "@/lib/providers/bulkacc";
import { AccsZoneError, listListings, categorySnapshot, isAccsZoneConfigured } from "@/lib/providers/accszone";

export const dynamic = "force-dynamic";

/** A read-only, admin-gated check. Never render upstream messages or credentials. */
export default async function AccountCatalogHealthPage() {
  await requireAdmin("/admin/account-catalog");
  const catalog = await probeCatalog();
  // A single read using the same page size as the storefront, not a full walk.
  // It reveals whether the supplier's pagination exceeds our existing limit
  // without returning product data, credentials or arbitrary supplier messages.
  const firstPage = catalog.state === "serving"
    ? await listProducts(1).then((page) => ({
        accepted: page.items.length,
        pageSize: page.pageSize,
        totalPages: page.totalPages,
        totalCount: page.totalCount,
      })).catch(() => null)
    : null;
  const preferredConfigured = isAccsZoneConfigured();
  const probe = preferredConfigured ? await listListings({ page: 1 }).then(({ meta, listings }) =>
    `Listings: ${meta.total} reported across ${meta.last_page} pages. Page one: ${listings.length} received, ${listings.filter(row => row.available_stock > 0).length} in stock.`
  ).catch((error: unknown) => {
    if (!(error instanceof AccsZoneError)) return "Listing check failed before a response was available.";
    if (error.code === "unavailable") return "Shared request counter unavailable.";
    if (error.code === "bad_response") return "Invalid listing data or pagination.";
    if (error.status === 429) return `Listing request limited. Retry after ${error.retryAfterSeconds ?? 60} seconds.`;
    if ([401, 403].includes(error.status)) return `API access denied (HTTP ${error.status}). Check key and platform permissions.`;
    return `Listing check failed (status ${error.status}).`;
  }) : null;
  const tree = preferredConfigured ? await categorySnapshot().catch(() => null) : null;
  const descriptions = {
    not_configured: "The BulkAcc backup feed is not configured.",
    serving: "The BulkAcc backup feed returned products to a small live probe.",
    no_products: "The BulkAcc backup feed returned no products to the live probe. This does not distinguish an empty catalog from a refused request.",
    failed: "The BulkAcc backup feed could not be checked successfully.",
  } as const;
  const errorCode = catalog.state === "failed" && /^[a-z0-9_-]{1,60}$/i.test(catalog.code)
    ? catalog.code : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[1.5rem] font-medium tracking-tight">Account catalog status</h1>
        <p className="mt-1 text-sm text-ink-2">A read-only check. No account is purchased and no settings are changed.</p>
      </div>
      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold">BulkAcc · backup</h2>
        <p className="mt-2 text-sm">Status: <strong>{catalog.state}</strong></p>
        <p className="mt-1 text-sm text-ink-2">{descriptions[catalog.state]}</p>
        {catalog.state === "serving" && catalog.totalCount !== null && (
          <p className="mt-1 text-sm text-ink-2">Products reported by the feed: {catalog.totalCount}</p>
        )}
        {errorCode && <p className="mt-1 text-sm text-ink-2">Error code: {errorCode}</p>}
        {catalog.state === "serving" && firstPage && (
          <div className="mt-3 text-sm text-ink-2">
            <p>Storefront-size probe: {firstPage.accepted} valid listings on the first page.</p>
            <p>Feed-reported page size: {firstPage.pageSize}; total pages: {firstPage.totalPages}; total products: {firstPage.totalCount}.</p>
            <p>The full refresh allows up to 100 pages and 30 seconds to start page requests. A successful first page does not confirm a complete refresh.</p>
          </div>
        )}
        {catalog.state === "serving" && !firstPage && <p className="mt-3 text-sm text-ink-2">The storefront-size page could not be checked.</p>}
      </section>
      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold">AccsZone · primary</h2>
        <p className="mt-2 text-sm">Configured: <strong>{preferredConfigured ? "yes" : "no"}</strong></p>
        {probe && <p className="mt-2 text-sm">{probe}</p>}
        {tree ? <>
          <p className="mt-2 text-sm">{tree.value.length} active categories · {tree.stale ? "Cached, refresh delayed" : "Last checked"}: {tree.refreshedAt}</p>
          <p className="mt-1 text-sm text-ink-2">Categories do not confirm product stock or checkout availability.</p>
          <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">View API categories</summary>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">{tree.value.map(row => <li key={row.id}>{row.title} · ID {row.id}</li>)}</ul>
          </details>
        </> : preferredConfigured && <p role="status">Category snapshot unavailable. Check supplier access and snapshot storage.</p>}
      </section>
      <p className="text-sm text-ink-2">Share the status and error code with support if you need help. Never share keys or tokens.</p>
    </div>
  );
}
