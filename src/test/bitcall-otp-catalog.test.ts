vi.mock("@/lib/services/numbers/otp-route", () => ({ otpRoute: () => "bitcall" }));
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/services/numbers/otp-suppliers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/numbers/otp-suppliers")>();
  return { ...actual, readOtpOffersForSupplier: state.read };
});

import {
  bitcallOtpItemsForCountry,
  findOtpCheckoutOffer,
  otpPlanDiagnostics,
} from "@/lib/services/numbers/otp-catalog";
import { otpOfferPublicId } from "@/lib/services/numbers/otp-suppliers";
import type { OtpOffer } from "@/lib/services/numbers/otp-suppliers";

const offers: OtpOffer[] = [
  { supplier: "bitcall", ref: "private-service-id-1", country: "ng", app: "WhatsApp", costNgn: 250, stock: 3 },
  { supplier: "bitcall", ref: "private-service-id-2", country: "ng", app: "WhatsApp", costNgn: 400, stock: 20 },
  { supplier: "bitcall", ref: "private-service-id-3", country: "ng", app: "Signal", costNgn: 500, stock: 0 },
  { supplier: "bitcall", ref: "private-service-id-4", country: "ng", app: "Unknown app", costNgn: 250, stock: null },
];

beforeEach(() => {
  vi.clearAllMocks();
  state.read.mockResolvedValue({ offers, errorCode: null });
});

describe("Bitcall app-specific OTP catalogue", () => {
  it("keeps all app pools and hides provider references and costs", () => {
    const items = bitcallOtpItemsForCountry(offers, "ng", "Nigeria");
    expect(items.map((item) => item.name)).toEqual(["Signal", "Unknown app", "WhatsApp", "WhatsApp"]);
    expect(items.filter((item) => item.name === "WhatsApp").map((item) => item.stock)).toEqual([3, 20]);
    expect(new Set(items.map((item) => item.id)).size).toBe(4);
    const whatsapp = items.find((item) => item.name === "WhatsApp")!;
    expect(whatsapp).toMatchObject({
      source: "live",
      category: "verification",
      stock: 3,
      price: 1058,
      action: { label: "Choose service", href: expect.stringContaining("?country=ng") },
    });
    const signal = items.find((item) => item.name === "Signal")!;
    expect(signal).toMatchObject({ price: null, stock: 0, action: null });
    const payload = JSON.stringify(items);
    expect(payload).not.toContain("private-service-id");
    expect(payload).not.toContain("costNgn");
    expect(payload).not.toContain("250");
  });

  it("lists and resolves an offer whose id names no app", async () => {
    // `if (!app) continue` was the quietest way to lose a country's inventory:
    // the read succeeds, nothing errors, and the shelf is simply empty. The offer
    // is real stock, so it is listed under a neutral label and can still be bought.
    const unlabelled: OtpOffer = { supplier: "bitcall", ref: "opaque_ref_1", country: "ng", app: null, costNgn: 250, stock: 5 };
    const items = bitcallOtpItemsForCountry([unlabelled], "ng", "Nigeria");

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "Verification number",
      source: "live",
      stock: 5,
      price: 1058,
      action: { label: "Choose service" },
    });
    expect(JSON.stringify(items)).not.toContain("opaque_ref_1");

    state.read.mockResolvedValue({ offers: [unlabelled], errorCode: null, stale: false });
    const resolved = await findOtpCheckoutOffer("ng", items[0].id);
    expect(resolved.errorCode).toBeNull();
    expect(resolved.listing).toMatchObject({ app: "Verification number", priceNgn: 1058, purchasable: true });
  });

  it("shows Bitcall inventory for other countries without enabling unsupported checkout", () => {
    const beninOffer: OtpOffer = {
      supplier: "bitcall", ref: "private-benin-service", country: "bj", app: "WhatsApp",
      costNgn: 250, stock: 6,
    };
    const items = bitcallOtpItemsForCountry([beninOffer], "bj", "Benin");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "WhatsApp", category: "verification", source: "live", stock: 6,
      price: null, action: null, detail: "Benin · single-use verification",
    });
    expect(items[0].description).toContain("purchasing is locked for this country");
  });

  it("never relabels another country's or another supplier's offer as the selected country", async () => {
    const foreign = { ...offers[0], ref: "wrong-country", country: "us" };
    const otherSupplier: OtpOffer = { ...offers[0], ref: "wrong-supplier", supplier: "fleexa" };
    const items = bitcallOtpItemsForCountry([offers[0], foreign, otherSupplier], "ng", "Nigeria");
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(otpOfferPublicId("ng", offers[0].ref, offers[0].app));

    state.read.mockResolvedValue({ offers: [foreign, otherSupplier], errorCode: null });
    for (const ref of [foreign.ref, otherSupplier.ref]) {
      const result = await findOtpCheckoutOffer("ng", otpOfferPublicId("ng", ref, "WhatsApp"));
      expect(result.listing).toBeNull();
    }
  });

  it("re-resolves an opaque offer ID from the live listing before checkout", async () => {
    const id = otpOfferPublicId("ng", "private-service-id-1", "WhatsApp");
    const result = await findOtpCheckoutOffer("ng", id, { refresh: true });
    expect(state.read).toHaveBeenCalledWith("bitcall", "ng", "Nigeria", undefined, true);
    expect(result).toMatchObject({
      errorCode: null,
      listing: { id, app: "WhatsApp", countryCode: "ng", priceNgn: 1058, purchasable: true },
    });
    expect(JSON.stringify(result)).not.toContain("private-service-id");
    expect(JSON.stringify(result)).not.toContain("costNgn");
  });

  it("does not make an unpriced or out-of-stock pool purchasable", async () => {
    state.read.mockResolvedValue({
      offers: [
        { ...offers[0], ref: "no-cost", costNgn: null },
        { ...offers[0], ref: "sold-out", stock: 0 },
        { ...offers[0], ref: "loss-making", costNgn: 2000 },
      ],
      errorCode: null,
    });
    for (const ref of ["no-cost", "sold-out"]) {
      const result = await findOtpCheckoutOffer("ng", otpOfferPublicId("ng", ref, "WhatsApp"));
      expect(result.listing?.purchasable).toBe(false);
    }
    const repriced = await findOtpCheckoutOffer("ng", otpOfferPublicId("ng", "loss-making", "WhatsApp"));
    expect(repriced.listing).toMatchObject({ purchasable: true, priceNgn: 2600 });
  });

  it("rejects an offer ID that is absent from the current listing", async () => {
    const result = await findOtpCheckoutOffer("ng", "otp-000000000000000000000000");
    expect(result).toEqual({ listing: null, errorCode: null });
  });
});

it("explains margin locks separately from missing plans without counting sold-out pools", () => {
  const sample = [offers[0], { ...offers[1], costNgn: 2000 }, { ...offers[2], costNgn: 2000 }];
  expect(otpPlanDiagnostics("ng", sample)).toContain("Below margin: 0");
  expect(otpPlanDiagnostics("zz", sample)).toContain("No checkout plan");
  expect(bitcallOtpItemsForCountry(sample, "ng", "Nigeria").filter(item => item.action)).toHaveLength(2);
});

it("quotes one selected pool without changing the base country plan", async () => {
  vi.stubEnv("OTP_MARKUP_PERCENT", "30");
  vi.stubEnv("OTP_MIN_PROFIT_NGN", "100");
  vi.stubEnv("OTP_ROUND_NGN", "10");
  try {
    const pool = { ...offers[0], costNgn: 1201 };
    state.read.mockResolvedValue({ offers: [pool], errorCode: null });
    const [card] = bitcallOtpItemsForCountry([pool], "ng", "Nigeria");
    expect(card.price).toBe(1570);
    expect((await findOtpCheckoutOffer("ng", card.id)).listing).toMatchObject({ priceNgn: 1570, plan: { price: 1570 }, purchasable: true });
    vi.stubEnv("OTP_ROUND_NGN", "0");
    expect(bitcallOtpItemsForCountry([pool], "ng", "Nigeria")[0].action).toBeNull();
  } finally { vi.unstubAllEnvs(); }
  expect(bitcallOtpItemsForCountry([offers[0]], "ng", "Nigeria")[0].price).toBe(1058);
});
