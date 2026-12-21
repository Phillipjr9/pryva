import { afterEach, expect, it, vi } from "vitest";
import { feedStatus, fundingMessage, readMonitor } from "@/lib/admin/supplier-monitor";

const state = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock("@/db", () => ({ db: { select: state.select } }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("reads only metadata in one query without probing suppliers or exposing keys", async () => {
  vi.stubEnv("DATABASE_URL", "postgres://test/db");
  vi.stubEnv("FLEEXA_API_KEY", "private-test-scope");
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  state.select.mockReturnValue({ from: () => ({ where: async () => [] }) });
  const rows = await readMonitor();
  expect(state.select).toHaveBeenCalledTimes(1);
  expect(Object.keys(state.select.mock.calls[0][0])).not.toContain("payload");
  expect(rows.find(row => row.id === "rentals")?.status).toBe("Not published");
  expect(JSON.stringify(rows)).not.toMatch(/private-test-scope|supplier:|leaseOwner/);
  expect(network).not.toHaveBeenCalled();
});

it("distinguishes expired snapshots from failures and active refreshes", () => {
  const row = { refreshedAt: new Date(0), leaseOwner: null, leaseExpiresAt: null };
  expect(feedStatus(row, 30, 29000)).toBe("Fresh");
  expect(feedStatus(row, 30, 30000)).toBe("Refresh due");
  const leased = { ...row, leaseExpiresAt: new Date(40000) };
  expect(feedStatus(leased, 30, 30000)).toBe("Retry cooldown");
  expect(feedStatus({ ...leased, leaseOwner: "owner" }, 30, 30000)).toBe("Refreshing");
});

it("does not mistake unknown funds for zero or mix currency alert thresholds", () => {
  vi.stubEnv("SUPPLIER_LOW_BALANCE_USD", "10");
  expect(fundingMessage({ balance: null, currency: "USD" })).toBe("Balance unavailable");
  expect(fundingMessage({ balance: 9, currency: "usd" })).toBe("Low balance · 9 USD");
  expect(fundingMessage({ balance: 10, currency: "USD" })).toBe("10 USD");
  expect(fundingMessage({ balance: 0, currency: "NGN" })).toBe("Low balance · 0 NGN");
});

it("checks account wallets independently, converting BulkAcc micros before USD alerts", async () => {
  vi.stubEnv("SUPPLIER_LOW_BALANCE_USD", "10");
  const zone = vi.spyOn(await import("@/lib/providers/accszone"), "getBalance").mockResolvedValue("10.250000");
  const bulk = vi.spyOn(await import("@/lib/providers/bulkacc"), "getBalanceMicros").mockResolvedValue(9999999);
  try {
    const feeds = (await import("@/lib/admin/supplier-monitor")).monitoredFeeds();
    expect(await feeds.find(f => f.id === "accszone")?.balance?.()).toBe("10.25 USD");
    expect(await feeds.find(f => f.id === "bulkacc")?.balance?.()).toBe("Low balance · 9.999999 USD");
  } finally { zone.mockRestore(); bulk.mockRestore(); }
});
