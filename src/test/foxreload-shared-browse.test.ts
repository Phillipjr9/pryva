import { afterEach, expect, it, vi } from "vitest";
import { readFoxreloadBrowsePage, readFoxreloadBrowseCategories } from "@/lib/providers/foxreload";

const shared = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/shared-snapshot", () => ({ readSharedSnapshot: shared }));
vi.mock("@/lib/platform/rate-limit", () => ({ createRateLimiter: () => async () => ({ allowed: true }) }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("shares only bounded first pages and isolates credentials, shelves and stock filters", async () => {
  vi.stubEnv("DATABASE_URL", "postgres://embedded-test/db");
  vi.stubEnv("FOXRELOAD_API_KEY", "first-secret");
  const fetcher = vi.fn(async (url: string) => Response.json(url.includes("/search") ? [] : { items: [] }));
  vi.stubGlobal("fetch", fetcher);
  shared.mockResolvedValue({ value: [], refreshedAt: new Date().toISOString() });
  await readFoxreloadBrowseCategories();
  shared.mockResolvedValue({ value: { rows: [] }, refreshedAt: new Date().toISOString() });
  await readFoxreloadBrowsePage({ category: "games" });
  await readFoxreloadBrowsePage({ category: "games", inStockOnly: true });
  await readFoxreloadBrowsePage({ category: "gift-cards" });
  vi.stubEnv("FOXRELOAD_API_KEY", "second-secret");
  await readFoxreloadBrowsePage({ category: "games" });
  expect(fetcher).not.toHaveBeenCalled();
  await readFoxreloadBrowsePage({ category: "games", cursor: "next" });
  await readFoxreloadBrowsePage({ category: "custom" });
  await readFoxreloadBrowsePage({ query: "private query" });
  expect(fetcher).toHaveBeenCalledTimes(3);
  const keys = shared.mock.calls.map(([options]) => options.key);
  expect(keys).toHaveLength(5);
  expect(new Set(keys).size).toBe(5);
  expect(keys.join()).not.toContain("secret");
});
