vi.mock("@/lib/services/numbers/otp-route", () => ({ otpRoute: () => "bitcall" }));
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findPlan, plansFor } from "@/lib/services/catalog";

/**
 * Fulfilment is the point where a customer's wallet meets a real supplier, so
 * these pin the two properties that matter: an allowlisted plan really buys,
 * and anything we cannot name precisely is refused *before* any call goes out.
 */
const provider = vi.hoisted(() => ({
  configured: true,
  buySms: vi.fn(),
  listServices: vi.fn(),
  buyRental: vi.fn(),
  listAreas: vi.fn(),
  cancelSms: vi.fn(),
}));
const bitcall = vi.hoisted(() => ({ configured: true, buyOtp: vi.fn(), listOtp: vi.fn(), detail: vi.fn() }));

vi.mock("@/lib/providers/fleexa", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers/fleexa")>();
  return {
    ...actual,
    isFleexaConfigured: () => provider.configured,
    buyFleexaSmsNumber: bitcall.buyOtp,
    listFleexaSmsServices: provider.listServices,
    buyFleexaRental: provider.buyRental,
    listFleexaRentAreas: provider.listAreas,
    cancelFleexaSms: provider.cancelSms,
  };
});

vi.mock("@/lib/providers/bitcall", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers/bitcall")>();
  return {
    ...actual,
    isBitcallConfigured: () => bitcall.configured,
    listBitcallOtpServices: async (filter: { countryCode: string }) => {
      const rows = await bitcall.listOtp(filter) as Array<{ countryCode: string }>;
      return rows.filter((row) => row.countryCode.split("_")[0] === filter.countryCode.split("_")[0]);
    },
    listBitcallOtpCountryEntries: async () => ["NG", "US", "GB", "CA", "DE", "GH"]
      .map((code) => ({ countryCode: `${code}_1`, name: null, pools: [] })),
    getBitcallOtpOffer: bitcall.detail,
    buyBitcallOtpActivation: bitcall.buyOtp,
  };
});

const { cancelUpstream, fulfillPlan, isPlanFulfillable } = await import("@/lib/services/fulfillment");
const { clearOtpCatalogueCache } = await import("@/lib/services/numbers/otp-suppliers");

beforeEach(() => {
  vi.clearAllMocks();
  clearOtpCatalogueCache();
  provider.configured = true;
  bitcall.configured = true;
  // The mock applies the provider country filter to these fixture rows.
  bitcall.listOtp.mockImplementation(async () => SMS_SERVICES);
  bitcall.detail.mockImplementation(async (ref: string) => {
    const rows = await bitcall.listOtp.mock.results.at(-1)?.value as Array<{ countryCode: string; offers: Array<{ serviceId: string }> }>;
    const row = rows?.find((entry) => entry.offers.some((offer) => offer.serviceId === ref));
    const offer = row?.offers.find((entry) => entry.serviceId === ref);
    return offer && row ? { ...offer, countryCode: row.countryCode } : null;
  });
  bitcall.buyOtp.mockResolvedValue({ activationId: "act-1", phoneNumber: "+2348000000000", price: 100, currency: "NGN", status: "pending" });
});
afterEach(() => { vi.restoreAllMocks(); });

/**
 * A catalog quote for every deliverable destination, priced far below what the
 * storefront charges so the margin guard passes. The guard reads the price from
 * this listing before buying, because the buy call only reports its price after
 * the owner's balance has already been spent.
 */
const SMS_SERVICES = ["ng", "us", "gb", "ca", "de", "gh"].map((country) => ({
  countryCode: country.toUpperCase(),
  name: country.toUpperCase(),
  offers: [{ serviceId: `svc-${country}`, price: 100, currency: "NGN", availableCount: 10 }],
}));

/** Plans we can deliver, and the provider-published service ID selected per country. */
const DELIVERABLE: Array<[slug: string, serviceId: string]> = [
  ["vn-ng", "svc-ng"], ["vn-us", "svc-us"], ["vn-uk", "svc-gb"],
  ["vn-ca", "svc-ca"], ["vn-de", "svc-de"], ["vn-gh", "svc-gh"],
];

/**
 * Plans that are advertised but cannot be delivered: no eSIM or proxy endpoint
 * exists, and the provider sells one unit per call so bundles cannot be
 * honoured. Each must fail closed.
 *
 * The four email tiers used to be listed here. They are no longer in the
 * catalogue at all, which is a strictly stronger position than failing closed --
 * see the dedicated test below.
 */
const UNDELIVERABLE = [
  "proxy-ng-1", "proxy-ng-5", "proxy-us-5", "proxy-eu-10", "proxy-ng-25",
  "vn-otp-5",
  "rent-ng-7",
];

describe("fulfilment", () => {
  it("does not expose written eSIM samples as catalogue plans", () => {
    for (const slug of ["esim-ng-1", "esim-ng-5", "esim-africa", "esim-europe", "esim-us", "esim-global"]) {
      expect(findPlan(slug)).toBeUndefined();
      expect(isPlanFulfillable(slug)).toBe(false);
    }
  });

  it("refuses unsupported country slugs even when they look like a valid virtual-number pattern", () => {
    for (const slug of ["vn-ke", "vn-za", "vn-in", "vn-ae", "vn-fr", "vn-nl", "vn-br", "vn-es", "vn-it", "vn-pl", "vn-id", "vn-ph", "vn-tr", "vn-mx"]) {
      expect(isPlanFulfillable(slug)).toBe(false);
    }
  });
  it("refuses everything when no provider key is configured", async () => {
    bitcall.configured = false;
    await expect(fulfillPlan(findPlan("vn-ng")!)).rejects.toMatchObject({ code: "NO_API_KEY" });
    expect(bitcall.buyOtp).not.toHaveBeenCalled();
  });

  it("rejects a rental before a provider call when the rental key is missing, without affecting Bitcall", async () => {
    provider.configured = false;
    await expect(fulfillPlan(findPlan("rent-ng-30")!)).rejects.toMatchObject({ code: "NO_API_KEY", message: "Live fulfilment is not configured" });
    expect(provider.listAreas).not.toHaveBeenCalled();
    expect(provider.buyRental).not.toHaveBeenCalled();
    await expect(fulfillPlan(findPlan("vn-ng")!)).resolves.toMatchObject({ provider: "bitcall" });
  });

  it.each(DELIVERABLE)("buys a real number for %s and returns the provider receipt", async (slug, serviceId) => {
    const result = await fulfillPlan(findPlan(slug)!);

    expect(bitcall.buyOtp).toHaveBeenCalledWith(serviceId);
    expect(result).toMatchObject({
      provider: "bitcall",
      providerRequestId: "act-1",
      referenceCode: "+2348000000000",
      // The code arrives later; the order page polls for it.
      otpCode: null,
    });
    // No provider expiry, so fall back to the plan's own delivery window.
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  describe("margin guard", () => {
    const plan = findPlan("vn-ng")!;
    const receipt = { activationId: "act-1", phoneNumber: "+2348000000000", price: 100, currency: "NGN", status: "pending" };
    /** Quote a cost for the destination we are about to buy. */
    function quote(priceNgn: number | null) {
      // Catalogues are cached briefly in production; a re-quote here has to be
      // seen, so the cache is cleared with it.
      clearOtpCatalogueCache();
      bitcall.listOtp.mockResolvedValue([{ countryCode: "NG_1", name: "WhatsApp", offers: [{ serviceId: "svc-ng", price: priceNgn, currency: "NGN", availableCount: 10 }] }]);
    }

    it("refuses to spend when the provider costs more than we charge", async () => {
      quote(plan.price * 2);
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await expect(fulfillPlan(plan)).rejects.toMatchObject({ code: "UNPROFITABLE", status: 503 });
      expect(bitcall.buyOtp).not.toHaveBeenCalled();
      // The owner must be able to see why; the customer never does.
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });

    it("refuses a margin below the floor but sells one that clears it", async () => {
      quote(Math.ceil(plan.price * 0.95));
      await expect(fulfillPlan(plan)).rejects.toMatchObject({ code: "UNPROFITABLE" });
      expect(bitcall.buyOtp).not.toHaveBeenCalled();

      quote(Math.floor(plan.price * 0.5));
      bitcall.buyOtp.mockResolvedValue(receipt);
      await expect(fulfillPlan(plan)).resolves.toMatchObject({ provider: "bitcall" });
      expect(bitcall.buyOtp).toHaveBeenCalledTimes(1);
    });

    it("refuses to spend when the provider does not report a price at all", async () => {
      quote(null);
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await expect(fulfillPlan(plan)).rejects.toMatchObject({ code: "COST_UNKNOWN", status: 503 });
      expect(bitcall.buyOtp).not.toHaveBeenCalled();
      error.mockRestore();
    });

    it("refuses before any spend when no service matches the destination", async () => {
      bitcall.listOtp.mockResolvedValue([]);
      await expect(fulfillPlan(plan)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      expect(bitcall.buyOtp).not.toHaveBeenCalled();
    });

    it("refuses when the matching destination is out of stock, before spending", async () => {
      bitcall.listOtp.mockResolvedValue([{ countryCode: "NG_1", name: "WhatsApp", offers: [{ serviceId: "svc-ng", price: 100, currency: "NGN", availableCount: 0 }] }]);
      await expect(fulfillPlan(plan)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      expect(bitcall.buyOtp).not.toHaveBeenCalled();
    });
  });

  it.each(UNDELIVERABLE)("fails closed on %s without contacting the provider", async (slug) => {
    const plan = findPlan(slug);
    expect(plan, `${slug} should exist in the catalog`).toBeDefined();

    await expect(fulfillPlan(plan!)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    expect(isPlanFulfillable(slug)).toBe(false);
    expect(bitcall.buyOtp).not.toHaveBeenCalled();
    expect(provider.buyRental).not.toHaveBeenCalled();
  });

  /**
   * Email is free, so it is not a plan and must never reach fulfilment at all.
   * This is the replacement for the four "fails closed on email-*" cases that
   * used to run here: failing closed still had to advertise a price and a plan
   * the provider could not honour. Absence removes the whole class of mistake --
   * there is no price to render, no tier to promise, and a legacy slug from an
   * old link or a bookmarked checkout resolves to nothing rather than to a
   * purchase.
   */
  it("has no email plans, and a legacy email slug still cannot be fulfilled", () => {
    expect(plansFor("email-otp")).toEqual([]);

    for (const slug of ["email-24", "email-30", "email-bundle", "email-team"]) {
      expect(findPlan(slug), `${slug} should no longer exist in the catalog`).toBeUndefined();
      expect(isPlanFulfillable(slug), `${slug} must never be fulfillable`).toBe(false);
    }

    expect(bitcall.buyOtp).not.toHaveBeenCalled();
    expect(provider.buyRental).not.toHaveBeenCalled();
  });

  it("resolves a rental area from the provider's own catalog instead of guessing one", async () => {
    provider.listAreas.mockResolvedValue([
      { id: "area-gh", country: "Ghana", pricePerMonthNgn: 4000, stock: 2 },
      { id: "area-ng", country: "Nigeria", pricePerMonthNgn: 5000, stock: 3 },
    ]);
    provider.buyRental.mockResolvedValue({
      rentalId: "rent-1", number: "+2348000000001", months: 3, expiresAt: null, raw: {},
    });

    const onRentalAttempt = vi.fn();
    const onRentalAccepted = vi.fn();
    provider.buyRental.mockImplementationOnce(async () => {
      expect(onRentalAttempt).toHaveBeenCalledOnce();
      return { rentalId: "rent-1", number: "+2348000000001", months: 3, expiresAt: null, raw: {} };
    });
    const result = await fulfillPlan(findPlan("rent-ng-90")!, { onRentalAttempt, onRentalAccepted });
    expect(onRentalAccepted).toHaveBeenCalledWith("rent-1");

    expect(provider.buyRental).toHaveBeenCalledWith({ area: "area-ng", months: 3 }, expect.any(Function));
    expect(result).toMatchObject({ provider: "fleexa", providerRequestId: "rent-1" });
  });

  it("does not let an unavailable first rental area hide a later usable area", async () => {
    provider.listAreas.mockResolvedValue([
      { id: "sold-out", country: "Nigeria", pricePerMonthNgn: 1000, stock: 0 },
      { id: "unknown-cost", country: "Nigeria", pricePerMonthNgn: null, stock: 2 },
      { id: "too-costly", country: "Nigeria", pricePerMonthNgn: 999999, stock: 2 },
      { id: "available", country: "Nigeria", pricePerMonthNgn: 5000, stock: 2 },
    ]);
    provider.buyRental.mockResolvedValue({ rentalId: "rent-2", number: "+2348000000002", months: 1, expiresAt: null, raw: {} });
    await fulfillPlan(findPlan("rent-ng-30")!, { onRentalAttempt: async () => undefined, onRentalAccepted: async () => undefined });
    expect(provider.buyRental).toHaveBeenCalledWith({ area: "available", months: 1 }, expect.any(Function));
  });

  it("does not buy a rental without a durable claim callback", async () => {
    provider.listAreas.mockResolvedValue([{ id: "area-ng", country: "Nigeria", pricePerMonthNgn: 5000, stock: 3 }]);
    await expect(fulfillPlan(findPlan("rent-ng-30")!)).rejects.toMatchObject({ code: "RENTAL_CLAIM_REQUIRED" });
    expect(provider.buyRental).not.toHaveBeenCalled();
  });

  it("refuses a rental with no matching coverage or no stock, before buying", async () => {
    provider.listAreas.mockResolvedValueOnce([{ id: "area-gh", country: "Ghana", pricePerMonthNgn: 4000, stock: 3 }]);
    await expect(fulfillPlan(findPlan("rent-ng-30")!)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    provider.listAreas.mockResolvedValueOnce([{ id: "area-ng", country: "Nigeria", pricePerMonthNgn: 5000, stock: 0 }]);
    await expect(fulfillPlan(findPlan("rent-ng-30")!)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    provider.listAreas.mockResolvedValueOnce([]);
    await expect(fulfillPlan(findPlan("rent-us-30")!)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(provider.buyRental).not.toHaveBeenCalled();
  });

  it("cancels a single-verification number upstream after a failed charge", async () => {
    await cancelUpstream({
      provider: "fleexa", providerRequestId: "req-1",
      service: "numbers", duration: "Single verification · 5 min window",
    });
    expect(provider.cancelSms).toHaveBeenCalledWith("req-1");
  });

  it("never fires an SMS cancel at a rental id, which has no cancel endpoint", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await cancelUpstream({
      provider: "fleexa", providerRequestId: "rent-1", service: "numbers", duration: "Rent for 30 days",
    });
    expect(provider.cancelSms).not.toHaveBeenCalled();
    // Must be loud: an uncancelled rental is real money needing reconciliation.
    expect(error).toHaveBeenCalled();
  });

  it("leaves non-provider orders alone", async () => {
    await cancelUpstream({ provider: "manual", providerRequestId: null, service: "accounts" });
    await cancelUpstream({ provider: "fleexa", providerRequestId: null, service: "numbers" });
    expect(provider.cancelSms).not.toHaveBeenCalled();
  });

  it("reports fulfillability consistently with the mapping", () => {
    for (const [slug] of DELIVERABLE) expect(isPlanFulfillable(slug), slug).toBe(true);
    expect(isPlanFulfillable("rent-ng-30")).toBe(true);
    expect(isPlanFulfillable("rent-ng-90")).toBe(true);
    expect(isPlanFulfillable("rent-us-30")).toBe(true);
    expect(isPlanFulfillable("rent-uk-30")).toBe(true);
    expect(isPlanFulfillable("not-a-plan")).toBe(false);
    expect(isPlanFulfillable(undefined)).toBe(false);
    expect(isPlanFulfillable(null)).toBe(false);
  });
});
