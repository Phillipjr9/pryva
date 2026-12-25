vi.mock("@/lib/services/numbers/otp-route", () => ({ otpRoute: () => "bitcall" }));
import { expect, it, vi } from "vitest";
import { checkNigeriaOtp } from "@/lib/admin/otp-check";
const mocks = vi.hoisted(() => ({ items: vi.fn(), read: vi.fn(), paused: vi.fn() }));
vi.mock("@/lib/services/numbers/otp-suppliers", () => ({ otpOfferPublicId: (_: string, ref: string) => `id-${ref}`, readOtpOffersForSupplier: mocks.read }));
vi.mock("@/lib/services/sales-controls", () => ({ salesPaused: mocks.paused }));
vi.mock("@/lib/services/numbers/otp-catalog", () => ({ otpPlanDiagnostics: () => "Below margin: 2.", bitcallOtpItemsForCountry: (_: unknown, c: string, n: string, enabled: boolean) => mocks.items() ?? [{ action: enabled }] }));

it.each([
  [{ errorCode: "INVALID_API_KEY" }, "Access rejected"],
  [{ errorCode: "RATE_LIMITED" }, "Rate limited"],
  [{ degraded: "funding" }, "Funding issue"],
  [{ errorCode: "SERVICE_RESPONSE_INVALID", stale: true }, "Conflicting"],
  [{ stale: true }, "Stale catalogue"],
  [{ partial: true }, "unconfirmed"],
  [{ errorCode: "private-value" }, "unconfirmed"],
  [{ offers: [] }, "No Nigeria offers"],
] as const)("does not claim readiness for %j", async (result, text) => {
  mocks.read.mockResolvedValueOnce(result);
  const message = await checkNigeriaOtp();
  expect(message).toContain(text);
  expect(message).not.toContain("private-value");
});
it("checks current inventory and respects sales pauses without claiming fulfilment", async () => {
  mocks.read.mockResolvedValue({ offers: [{}] });
  mocks.paused.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await checkNigeriaOtp()).toContain("0 selectable");
  expect(await checkNigeriaOtp()).toContain("1 selectable. Balance and fulfilment not verified");
  expect(mocks.read).toHaveBeenCalledWith("bitcall", "ng", "Nigeria", 12000, "checkout");
});
it("compares matched stocked pools only and never prints private references", async () => {
  const offers = [10, 30, 100, 80].map((costNgn, index) => ({ supplier: "bitcall", country: "ng", app: "same app", ref: `secret${index}`, costNgn }));
  mocks.read.mockResolvedValueOnce({ offers });
  mocks.items.mockReturnValueOnce([
    { id: "id-secret3", stock: 2, price: 120, action: true },
    { id: "id-secret0", stock: null, price: 100, action: true },
    { id: "id-secret2", stock: 1, price: 150, action: true },
    { id: "id-secret1", stock: 0, price: null, action: null },
  ]);
  const report = await checkNigeriaOtp();
  expect(report).toContain("2 with reported stock · 1 with unknown stock");
  expect(report).toContain("estimated cost ₦80 · retail ₦120 · difference before fees ₦40");
  expect(report).toContain("Below margin: 2");
  expect(report).not.toContain("secret");
});
it("distinguishes missing pool currency from FX and stock failures", async () => {
  mocks.read.mockResolvedValueOnce({ offers: [{ stock: 12, pricingIssue: "currency" }, { stock: 4, pricingIssue: "conversion" }, { stock: 0, pricingIssue: "currency" }] });
  mocks.items.mockReturnValueOnce([{ action: null }]);
  const report = await checkNigeriaOtp();
  expect(report).toContain("Sold out: 1");
  expect(report).toContain("Missing currency: 1 · Conversion unavailable: 1");
});

it("checks only readable US WhatsApp offers without revealing supplier identifiers", async () => {
  const { checkUsWhatsappOtp } = await import("@/lib/admin/otp-check");
  mocks.read.mockResolvedValueOnce({ offers: [
    { supplier: "bitcall", country: "us", app: "WhatsApp", ref: "private-ref", stock: 5, costNgn: 900 },
    { supplier: "bitcall", country: "us", app: "Telegram", ref: "other-secret", stock: 7, costNgn: 900 },
  ] });
  mocks.paused.mockResolvedValueOnce(false);
  mocks.items.mockReturnValueOnce([{ action: { href: "private" } }]);
  const result = await checkUsWhatsappOtp();
  expect(result).toContain("1 readable offer · 1 selectable");
  expect(result).toContain("final checkout and delivery were not tested");
  expect(result).not.toContain("private-ref");
  expect(result).not.toContain("other-secret");
  expect(mocks.read).toHaveBeenCalledWith("bitcall", "us", "United States", 12000, "checkout");
});

it("does not claim US WhatsApp availability from incomplete or empty catalogues", async () => {
  const { checkUsWhatsappOtp } = await import("@/lib/admin/otp-check");
  mocks.read.mockResolvedValueOnce({ offers: [], partial: true }).mockResolvedValueOnce({ offers: [] });
  expect(await checkUsWhatsappOtp()).toContain("could not be confirmed");
  expect(await checkUsWhatsappOtp()).toContain("does not prove the supplier has no stock");
});

it("reports an unavailable sales control without claiming a selectable offer", async () => {
  const { checkUsWhatsappOtp } = await import("@/lib/admin/otp-check");
  mocks.read.mockResolvedValueOnce({ offers: [{ supplier: "bitcall", country: "us", app: "WhatsApp", ref: "id", stock: 4, costNgn: 500 }] });
  mocks.paused.mockResolvedValueOnce(true);
  mocks.items.mockReturnValueOnce([{ action: null }]);
  const result = await checkUsWhatsappOtp();
  expect(result).toContain("0 selectable");
  expect(result).toContain("Sales are paused or sales controls are unavailable");
});
