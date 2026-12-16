import { expect, it, vi } from "vitest";
import { checkNigeriaOtp } from "@/lib/admin/otp-check";
const mocks = vi.hoisted(() => ({ read: vi.fn(), paused: vi.fn() }));
vi.mock("@/lib/services/numbers/otp-suppliers", () => ({ readOtpOffersForSupplier: mocks.read }));
vi.mock("@/lib/services/sales-controls", () => ({ salesPaused: mocks.paused }));
vi.mock("@/lib/services/numbers/otp-catalog", () => ({ bitcallOtpItemsForCountry: (_: unknown, c: string, n: string, enabled: boolean) => [{ action: enabled }] }));

it.each([
  [{ errorCode: "INVALID_API_KEY" }, "Access rejected"],
  [{ errorCode: "RATE_LIMITED" }, "Rate limited"],
  [{ degraded: "funding" }, "Funding issue"],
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
