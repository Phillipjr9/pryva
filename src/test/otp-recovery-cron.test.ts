import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ codes: vi.fn(), refunds: vi.fn(), gate: vi.fn(), preview: vi.fn() }));
vi.mock("@/lib/platform/demo-policy", () => ({ isPreviewDatabase: m.preview }));
vi.mock("@/lib/platform/rate-limit", () => ({ createRateLimiter: () => m.gate }));
vi.mock("@/lib/services/numbers/number-code-sync", () => ({ sweepPendingNumberCodes: m.codes }));
vi.mock("@/lib/services/auto-refund", () => ({ processAutoRefunds: m.refunds }));
import { POST } from "@/app/api/cron/otp/route";
const key = "x".repeat(40);
const run = (token = key) => POST(new Request("https://example.test", { method: "POST", headers: { authorization: `Bearer ${token}` } }));
beforeEach(() => {
  vi.stubEnv("OTP_SWEEP_SECRET", key);
  vi.stubEnv("OTP_SWEEP_REFUNDS", "false");
  vi.stubEnv("VERCEL_ENV", "production");
  m.gate.mockResolvedValue({ allowed: true });
  m.preview.mockReturnValue(false);
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
it("blocks invalid credentials, preview deployments and simulated databases", async () => {
  expect((await run("y".repeat(40))).status).toBe(401);
  m.preview.mockReturnValueOnce(true);
  expect((await run()).status).toBe(503);
  vi.stubEnv("VERCEL_ENV", "preview");
  expect((await run()).status).toBe(503);
  expect(m.gate).not.toHaveBeenCalled();
  expect(m.codes).not.toHaveBeenCalled();
});
it("fails closed when the shared guard is unavailable or busy", async () => {
  m.gate.mockResolvedValueOnce({ unavailable: true }).mockResolvedValueOnce({ allowed: false });
  expect((await run()).status).toBe(503);
  expect((await run()).status).toBe(429);
  expect(m.codes).not.toHaveBeenCalled();
});
it("requires separate opt-in for refund work", async () => {
  expect((await run()).status).toBe(200);
  expect(m.codes).toHaveBeenCalledWith(10, expect.any(Number));
  expect(m.refunds).not.toHaveBeenCalled();
  vi.stubEnv("OTP_SWEEP_REFUNDS", "true");
  expect((await run()).status).toBe(200);
  expect(m.refunds).toHaveBeenCalledWith(5, expect.any(Number));
});
