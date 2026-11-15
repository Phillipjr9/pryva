import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ shared: vi.fn(), countries: vi.fn(), services: vi.fn() }));
vi.mock("@/lib/platform/database-config", () => ({ persistentDatabaseConfigured: () => true }));
vi.mock("@/lib/platform/shared-snapshot", () => ({ readSharedSnapshot: mocks.shared }));
vi.mock("@/lib/providers/bitcall", () => ({
  isBitcallConfigured: () => true,
  listBitcallOtpCountryEntries: mocks.countries,
  listBitcallOtpServices: mocks.services,
  BitcallError: class BitcallError extends Error {},
  isAmbiguousBitcallOutcome: () => false,
  buyBitcallOtpActivation: vi.fn(),
}));
vi.mock("@/lib/providers/fleexa", () => ({
  isFleexaConfigured: () => false,
  FleexaError: class FleexaError extends Error {},
  listFleexaSmsServices: vi.fn(),
  buyFleexaSmsNumber: vi.fn(),
}));
import { clearOtpCatalogueCache, readFreshOtpOffersForCheckout, readOtpOffersForSupplier } from "@/lib/services/numbers/otp-suppliers";

beforeEach(() => {
  vi.clearAllMocks();
  clearOtpCatalogueCache();
  mocks.countries.mockResolvedValue([{ countryCode: "US_1", name: "United States" }]);
  mocks.services.mockResolvedValue([{ name: "WhatsApp", countryCode: null, offers: [
    { serviceId: "fresh", price: 500, currency: "NGN", availableCount: 9 },
  ] }]);
});

describe("persistent OTP catalogue", () => {
  it("publishes ranked offers from a complete provider result", async () => {
    mocks.shared.mockImplementation(async ({ refresh }) => ({ ...(await refresh()), stale: false }));
    const result = await readOtpOffersForSupplier("bitcall", "us", "United States");
    expect(result).toMatchObject({ partial: false, errorCode: null, offers: [{ ref: "fresh", stock: 9 }] });
    expect(mocks.services).toHaveBeenCalledOnce();
  });

  it("does not publish a partial provider walk as a healthy catalogue", async () => {
    mocks.countries.mockResolvedValue([{ countryCode: "US_1", name: "United States" }, { countryCode: "US_2", name: "France" }]);
    mocks.shared.mockImplementation(async ({ refresh }) => ({ ...(await refresh()), stale: false }));
    const result = await readOtpOffersForSupplier("bitcall", "us", "United States");
    expect(result).toMatchObject({ offers: [], degraded: "outage" });
    await expect(mocks.shared.mock.calls[0][0].refresh()).rejects.toThrow("incomplete");
  });

  it("does not publish offers based on an out-of-date shared country directory as fresh", async () => {
    mocks.shared.mockImplementation(async ({ key, refresh }) => {
      if (key.includes("otp-countries")) return { value: { entries: [{ countryCode: "US_1", name: "United States" }], fetchedAt: new Date().toISOString(), partial: false, degraded: null }, stale: true };
      return { ...(await refresh()), stale: false };
    });
    const result = await readOtpOffersForSupplier("bitcall", "us", "United States");
    expect(result).toMatchObject({ offers: [], degraded: "outage" });
  });

  it("checkout obtains a fresh independent provider read even when a shared snapshot exists", async () => {
    const cached = { offers: [{ supplier: "bitcall", country: "us", ref: "old", app: "WhatsApp", costNgn: 500, stock: 1 }],
      fetchedAt: new Date().toISOString(), partial: false, degraded: null };
    mocks.shared.mockResolvedValue({ value: cached, stale: false });
    expect((await readOtpOffersForSupplier("bitcall", "us", "United States")).offers[0].ref).toBe("old");
    const current = await readFreshOtpOffersForCheckout("bitcall", "us", "United States");
    expect(current).toMatchObject({ errorCode: null, offers: [{ ref: "fresh", stock: 9 }] });
    expect(mocks.services).toHaveBeenCalledOnce();
    expect(mocks.shared).toHaveBeenCalledOnce();
  });
});
