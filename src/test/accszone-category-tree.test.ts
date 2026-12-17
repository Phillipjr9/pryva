import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/lib/platform/database-config", () => ({ persistentDatabaseConfigured: () => false }));
vi.mock("@/lib/platform/demo-policy", () => ({ isPreviewDatabase: () => true }));
vi.mock("@/db", () => ({ db: {} }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
async function client() {
  vi.stubEnv("ACCSZONE_API_KEY", "test-only");
  return import("@/lib/providers/accszone");
}
const row = { id: 22, title: "Facebook Accounts", slug: "buy-facebook-accounts" };
const meta = { current_page: 1, last_page: 1, per_page: 100, total: 1 };
it("caches complete pages, strips image URLs and reads nested subcategories", async () => {
  const api = await client();
  const fetcher = vi.fn(async (url: string) => Response.json({ success: true, meta, data: url.includes("subcategories")
    ? { category: row, subcategories: [{ ...row, id: 129 }] } : [{ ...row, image: "private" }] }));
  vi.stubGlobal("fetch", fetcher);
  expect(await api.listAllCategories()).toEqual([row]);
  await api.listAllCategories();
  expect(await api.listAllSubcategories(22)).toEqual([{ ...row, id: 129 }]);
  expect(fetcher.mock.calls.map(([url]) => new URL(url).search)).toEqual(["?page=1&per_page=100", "?page=1&per_page=100"]);
});
it("shares a 429 cooldown across categories and inventory", async () => {
  const api = await client();
  const fetcher = vi.fn(async () => Response.json({ success: false }, { status: 429, headers: { "Retry-After": "90" } }));
  vi.stubGlobal("fetch", fetcher);
  await expect(api.listCategories()).rejects.toThrow();
  await expect(api.listListings()).rejects.toMatchObject({ code: "rate_limited" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("allows fifteen combined catalogue calls and refuses the sixteenth locally", async () => {
  const api = await client();
  const fetcher = vi.fn(async () => Response.json({ success: true, meta, data: [row] }));
  vi.stubGlobal("fetch", fetcher);
  for (let i = 0; i < 15; i++) await api.listCategories();
  await expect(api.getListing("example")).rejects.toMatchObject({ code: "rate_limited" });
  expect(fetcher).toHaveBeenCalledTimes(15);
});
it("fetches 1,238 listings in 13 calls, including sold-out rows, without fetching details", async () => {
  const api = await client();
  const fetcher = vi.fn(async (url: string) => {
    const params = new URL(url).searchParams;
    expect(params.get("per_page")).toBe("100");
    expect(params.has("include")).toBe(false);
    const page = Number(params.get("page"));
    return Response.json({ success: true, meta: { ...meta, current_page: page, total: 1238, last_page: 13 },
      data: Array.from({ length: page === 13 ? 38 : 100 }, (_, i) => ({ id: (page - 1) * 100 + i + 1, available_stock: i })) });
  });
  vi.stubGlobal("fetch", fetcher);
  const items = [];
  for (let page = 1; ; page++) {
    const result = await api.listListings({ page });
    items.push(...result.listings);
    if (result.meta.last_page === page) break;
  }
  expect(items).toHaveLength(1238);
  expect(items[0].available_stock).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(13);
});
it("rejects missing pagination rather than assuming one complete page", async () => {
  const api = await client();
  vi.stubGlobal("fetch", async () => Response.json({ success: true, data: [row] }));
  await expect(api.listListings()).rejects.toMatchObject({ code: "bad_response" });
});
it.each([44, 300])("respects the exact %i second upstream window without extending it on local retries", async seconds => {
  const api = await client();
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ success: false, error_code: "rate_limit_exceeded" },
      { status: 429, headers: { "Retry-After": String(seconds) } }))
      .mockResolvedValueOnce(Response.json({ success: true, data: [row], meta }));
    vi.stubGlobal("fetch", fetcher);
    await expect(api.listCategories()).rejects.toMatchObject({ retryAfterSeconds: seconds });
    vi.advanceTimersByTime(seconds * 1000 - 1);
    await expect(api.listListings()).rejects.toMatchObject({ status: 429 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect((await api.listCategories()).categories).toEqual([row]);
  } finally { vi.useRealTimers(); }
});
