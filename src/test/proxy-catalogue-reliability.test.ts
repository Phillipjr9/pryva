import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: vi.fn(), configured: vi.fn(), read: vi.fn() }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/platform/database-config", () => ({ persistentDatabaseConfigured: () => false }));
vi.mock("@/lib/identity/auth", () => ({ getCurrentUser: state.user }));
vi.mock("@/lib/platform/financial-environment", () => ({ financialActionsUnavailable: () => false }));
vi.mock("@/lib/providers/fleexa", () => ({ isFleexaConfigured: state.configured, getFleexaProxyCatalogue: state.read }));
import { clearLocalSnapshots } from "@/lib/platform/shared-snapshot";
import { GET } from "@/app/api/proxies/plans/route";

const supplier = {
  status: { enabled: true, currency: "NGN", expiryHours: 6 },
  plans: [{ id: "plan-1", label: "One IP", quantity: 1, priceNgn: 1000, perIpNgn: 1000 }],
  countries: [{ code: "US", name: "United States", states: ["Random"] }],
  categories: [{ id: "http", name: "HTTP", description: "Proxy", type: 2 }],
};
beforeEach(() => {
  vi.clearAllMocks(); clearLocalSnapshots();
  vi.stubEnv("FLEEXA_API_KEY", "private-test-key");
  vi.stubEnv("FLEEXA_BASE_URL", ""); vi.stubEnv("FLEEXA_API_URL", "");
  state.user.mockResolvedValue({ id: "user" }); state.configured.mockReturnValue(true);
  state.read.mockResolvedValue(supplier);
});
afterEach(() => { clearLocalSnapshots(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("proxy catalogue browsing", () => {
  it("coalesces concurrent visitors and returns retail prices without supplier cost", async () => {
    const responses = await Promise.all(Array.from({ length: 20 }, () => GET()));
    expect(state.read).toHaveBeenCalledOnce();
    for (const response of responses) {
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({ ok: true, stale: false, plans: [{ id: "plan-1", priceNgn: 1150 }] });
      expect(JSON.stringify(body)).not.toContain("perIpNgn");
      expect(JSON.stringify(body)).not.toContain("private-test-key");
    }
  });
  it("returns the last complete catalogue marked stale while a refresh fails", async () => {
    const now = Date.now();
    await GET();
    vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
    state.read.mockRejectedValue(new Error("supplier unavailable"));
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stale: true, plans: [{ id: "plan-1", priceNgn: 1150 }] });
  });
  it("isolates supplier keys and base URLs", async () => {
    await GET(); vi.stubEnv("FLEEXA_API_KEY", "other-key"); await GET();
    vi.stubEnv("FLEEXA_BASE_URL", "https://example.test"); await GET();
    expect(state.read).toHaveBeenCalledTimes(3);
  });
  it("preserves auth and fails closed if the first supplier read fails", async () => {
    state.user.mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);
    expect(state.read).not.toHaveBeenCalled();
    state.read.mockRejectedValue(new Error("private upstream details"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Proxy plans could not be loaded right now." });
  });
});
