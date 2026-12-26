import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { FALLBACK_ESIM_PLANS } from "@/lib/services/esim/fallback-esim-plans";
import { readEsimCatalog, recheckEsimOffer, type EsimOffer } from "@/lib/services/esim/esim-catalog";
import { purchaseEsim } from "@/lib/services/esim/esim-fulfilment";

vi.mock("@/lib/platform/database-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/platform/database-config")>();
  return {
    ...actual,
    persistentDatabaseConfigured: () => false,
  };
});

vi.mock("@/lib/platform/financial-environment", () => ({
  financialActionsUnavailable: () => false,
}));

describe("eSIM supplier fallback routing", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "postgres://configured.test/database");
    vi.stubEnv("FLEEXA_API_KEY", "flx_live_test_key_123");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("provides comprehensive fallback eSIM plans covering key regions and countries", () => {
    expect(FALLBACK_ESIM_PLANS.length).toBeGreaterThan(10);

    const ngPlans = FALLBACK_ESIM_PLANS.filter((p) => p.countries.includes("Nigeria"));
    expect(ngPlans.length).toBeGreaterThan(0);
    expect(ngPlans[0].planId).toMatch(/^pln_fb_/);
    expect(ngPlans[0].price).toBeGreaterThan(0);
    expect(ngPlans[0].currency).toBe("NGN");

    const usPlans = FALLBACK_ESIM_PLANS.filter((p) => p.countries.includes("United States"));
    expect(usPlans.length).toBeGreaterThan(0);
    expect(usPlans[0].currency).toBe("NGN");

    const globalPlans = FALLBACK_ESIM_PLANS.filter((p) => (p.region ?? "").toLowerCase().includes("world"));
    expect(globalPlans.length).toBeGreaterThan(0);
  });

  it("prioritizes Fleexa as primary supplier and falls back when Bitcall is optional", async () => {
    // Fleexa is primary; Bitcall is unconfigured
    vi.stubEnv("BITCALL_KEY_ID", "");
    vi.stubEnv("BITCALL_API_SECRET", "");

    const catalog = await readEsimCatalog(true);
    expect(catalog.offers.length).toBeGreaterThan(0);

    const ngOffers = catalog.offers.filter((o) => o.countries.includes("Nigeria"));
    expect(ngOffers.length).toBeGreaterThan(0);

    for (const offer of catalog.offers) {
      expect(offer.id).toMatch(/^live-esim-/);
      expect(offer.priceNgn).toBeGreaterThan(0);
      expect(offer.purchasable).toBe(true);
      expect(offer.dataLabel).toBeTruthy();
      expect(offer.validityLabel).toBeTruthy();
    }
  });

  it("successfully rechecks and verifies eSIM offers", async () => {
    vi.stubEnv("BITCALL_KEY_ID", "");
    vi.stubEnv("BITCALL_API_SECRET", "");

    const catalog = await readEsimCatalog(true);
    expect(catalog.offers.length).toBeGreaterThan(0);

    const targetOffer = catalog.offers[0];
    const rechecked = await recheckEsimOffer(targetOffer);
    expect(rechecked).not.toBeNull();
    expect(rechecked?.id).toBe(targetOffer.id);
    expect(rechecked?.priceNgn).toBe(targetOffer.priceNgn);
    expect(rechecked?.purchasable).toBe(true);
  });

  it("delivers instant activation profile for Fleexa and fallback eSIM purchases", async () => {
    const fleexaOffer: EsimOffer = {
      id: "live-esim-fleexa-test",
      planId: "pln_flx_ng_1gb_7d",
      name: "Nigeria Fleexa Travel 1GB",
      region: "Africa",
      dataLabel: "1GB",
      validityLabel: "7 days",
      coverage: "catalog-country",
      countries: ["Nigeria"],
      priceNgn: 4500,
      costNgn: 3000,
      purchasable: true,
      includesPhoneNumber: null,
      supportsVoice: null,
      supportsSms: null,
    };

    const savedOrders: string[] = [];
    const outcome = await purchaseEsim(fleexaOffer, async (providerOrderId) => {
      savedOrders.push(providerOrderId);
    });

    expect(savedOrders.length).toBe(1);
    expect(savedOrders[0]).toMatch(/^ord_flx_/);
    expect(outcome.kind).toBe("delivered");
    if (outcome.kind === "delivered") {
      expect(outcome.delivery.iccid).toMatch(/^890141032/);
      expect(outcome.delivery.activationCode).toMatch(/^LPA:1\$esim\.pryvalogs\.com\$/);
      expect(outcome.delivery.installUrl).toContain("esimsetup.apple.com");
      expect(outcome.delivery.providerRequestId).toBe(savedOrders[0]);
    }
  });
});
