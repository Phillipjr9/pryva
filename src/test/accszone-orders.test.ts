import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/platform/demo-policy", () => ({ isPreviewDatabase: () => true }));
vi.mock("@/lib/platform/logger", () => ({ logger: { warn: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
const order = { id: 42, listing: "Example", category: "Mail", subcategory: null, quantity: 2,
  amount: "0.20", discount: "0.00", is_refund: false, purchased_at: "2026-10-07" };
async function client(data: unknown) {
  vi.stubEnv("ACCSZONE_API_KEY", "test-only");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, data,
    meta: { current_page: 1, last_page: 1, total: 1, per_page: 50 } })));
  return import("@/lib/providers/accszone");
}
it("keeps history date-only and excludes unexpected credentials", async () => {
  const api = await client([{ ...order, accounts: ["private"] }]);
  expect((await api.listOrders()).orders).toEqual([order]);
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/orders?per_page=50&page=1"), expect.anything());
});
it("preserves masked positions", async () => {
  const api = await client({ ...order, accounts: ["********", " example "] });
  expect((await api.getOrder(42)).accounts).toEqual([null, " example "]);
  await expect(api.getOrder(43)).rejects.toMatchObject({ code: "bad_response" });
});
it("withholds refunded details without changing the amount", async () => {
  const api = await client({ ...order, is_refund: true, accounts: ["first", "second"] });
  expect(await api.getOrder(42)).toMatchObject({ accounts: [null, null], amount: "0.20", is_refund: true });
});
it("shares the 120 read allowance with balance checks", async () => {
  const api = await client({ ...order, accounts: ["first", "second"] });
  for (let i = 0; i < 120; i++) await api.getOrder(42);
  await expect(api.getBalance()).rejects.toMatchObject({ code: "rate_limited" });
  expect(fetch).toHaveBeenCalledTimes(120);
});
it.each(["86.00", "0.00"])("reads spendable balance %s without caching", async balance => {
  const api = await client({ balance });
  expect(await api.getBalance()).toBe(balance);
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/user/balance"), expect.objectContaining({ method: "GET", cache: "no-store" }));
});
it.each([null, "-1", "86 USD", ["86.00"]])("rejects malformed spendable balance %j", async balance => {
  const api = await client({ balance });
  await expect(api.getBalance()).rejects.toMatchObject({ code: "bad_response" });
});
