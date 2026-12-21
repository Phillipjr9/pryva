import { afterEach, expect, it, vi } from "vitest";
const shared = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/rate-limit", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/platform/rate-limit")>(), createRateLimiter: () => shared,
}));
import { guardCatalogue } from "@/lib/platform/catalogue-guard";
const request = (path: string, ip = "192.0.2.1") => new Request(`https://example.test/api/accounts/${path}`, { headers: { "x-forwarded-for": ip } });
afterEach(() => { vi.useRealTimers(); shared.mockReset(); });
it("shares a budget across searches and categories, caches only denials, and resets", async () => {
  vi.useFakeTimers();
  shared.mockResolvedValueOnce({allowed:false,resetTime:Date.now()+5000}).mockResolvedValue({allowed:true});
  expect((await guardCatalogue(request("listings?search=mail")))?.status).toBe(429);
  expect((await guardCatalogue(request("categories")))?.headers.get("Retry-After")).toBe("5");
  expect(shared).toHaveBeenCalledTimes(1);
  expect(await guardCatalogue(request("categories","192.0.2.2"))).toBeNull();
  vi.advanceTimersByTime(5001);
  expect(await guardCatalogue(request("listings"))).toBeNull();
  expect(await guardCatalogue(request("categories"))).toBeNull();
  expect(shared).toHaveBeenCalledTimes(4);
});
it("rejects oversized queries before using the database", async () => {
  expect((await guardCatalogue(request("listings?q="+"x".repeat(4096))))?.status).toBe(414);
  expect(shared).not.toHaveBeenCalled();
});
it("backs off briefly when the shared counter is unavailable", async () => {
  vi.useFakeTimers();
  shared.mockResolvedValueOnce({allowed:false,unavailable:true}).mockResolvedValue({allowed:true});
  for (const path of ["categories","listings"]) expect((await guardCatalogue(request(path)))?.status).toBe(503);
  expect(shared).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2001);
  expect(await guardCatalogue(request("listings"))).toBeNull();
});
