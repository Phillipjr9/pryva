import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/platform/logger", () => ({ logger: { warn: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const input = { listingId: 64, quantity: 2, clientReference: "3f8a1c22-9e4b-4f2a-bd51-0c7e5a9d1234" };
async function buy(fetcher: ReturnType<typeof vi.fn>) {
  vi.stubEnv("ACCSZONE_API_KEY", "test-only");
  vi.stubGlobal("fetch", fetcher);
  return (await import("@/lib/providers/accszone")).purchaseAccounts(input);
}
it("replays an identical request once and excludes revoked entries without parsing the rest", async () => {
  const raw = "  example:field:extra:value  ";
  const send = vi.fn().mockRejectedValueOnce(new DOMException("lost", "AbortError"))
    .mockResolvedValueOnce(Response.json({ success: true, data: { quantity: 2, order_id: 42, replayed: true, accounts: [raw, "********"] } }));
  await expect(buy(send)).resolves.toMatchObject({ order_id: 42, accounts: [raw], replayed: true });
  expect(send.mock.calls.map(([, options]) => JSON.parse(options.body))).toEqual(Array(2).fill({ ad_id: 64, quantity: 2, client_reference: input.clientReference }));
});
it("stops after two lost connections", async () => {
  const send = vi.fn().mockRejectedValue(new TypeError("offline"));
  await expect(buy(send)).rejects.toMatchObject({ code: "network_error" });
  expect(send).toHaveBeenCalledTimes(2);
});
it.each([[400, "insufficient_balance"], [400, "insufficient_stock"], [400, "insufficient_accounts"], [404, "listing_unavailable"], [400, "promo_invalid"], [429, "promo_attempts_exceeded"]] as const)("never retries %s %s", async (status, code) => {
  const send = vi.fn().mockResolvedValue(Response.json({ success: false, error_code: code }, { status }));
  await expect(buy(send)).rejects.toMatchObject({ code });
  expect(send).toHaveBeenCalledTimes(1);
});
it.each([[500, "internal_error", true], [500, "unknown", false], [409, "client_reference_conflict", true], [502, "internal_error", false]] as const)("classifies %s %s by code and status", async (status, error_code, confirmedRefusal) => {
  const send = vi.fn().mockResolvedValue(Response.json({ success: false, error_code }, { status }));
  await expect(buy(send)).rejects.toMatchObject({ confirmedRefusal });
  expect(send).toHaveBeenCalledTimes(1);
});
it("does not reverse an uncertain first attempt when the replay is refused", async () => {
  const send = vi.fn().mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ success: false, error_code: "internal_error" }, { status: 500 }));
  await expect(buy(send)).rejects.toMatchObject({ confirmedRefusal: false, code: "network_error" });
});
