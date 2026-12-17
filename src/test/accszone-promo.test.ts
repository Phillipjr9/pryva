import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/platform/demo-policy", () => ({ isPreviewDatabase: () => true }));
vi.mock("@/lib/platform/logger", () => ({ logger: { warn: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
const data = { valid: true, original_amount: "50.00", discount: "5.00", final_amount: "45.00" };
async function client(body: unknown, status = 200) {
  vi.stubEnv("ACCSZONE_API_KEY", "test-only");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
  return import("@/lib/providers/accszone");
}
it("limits successful validations to 20 per minute", async () => {
  const api = await client({ success: true, data });
  await expect(api.validatePromo("SAVE10", 0)).rejects.toMatchObject({ code: "invalid_subtotal" });
  for (let i = 0; i < 20; i++) expect((await api.validatePromo("SAVE10", 50)).discount).toBe("5.00");
  await expect(api.validatePromo("SAVE10", 50)).rejects.toMatchObject({ status: 429 });
  expect(fetch).toHaveBeenCalledTimes(20);
});
it("honours the shared wrong-code cooldown", async () => {
  const api = await client({ success: false, error_code: "promo_attempts_exceeded", retry_after: 420 }, 429);
  await expect(api.validatePromo("TEST", 50)).rejects.toMatchObject({ retryAfterSeconds: 420 });
  await expect(api.validatePromo("SAVE10", 50)).rejects.toMatchObject({ status: 429 });
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("rejects inconsistent totals", async () => {
  const api = await client({ success: true, data: { ...data, discount: "20.00" } });
  await expect(api.validatePromo("SAVE10", 50)).rejects.toMatchObject({ code: "bad_response" });
});
