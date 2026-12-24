import { afterEach, describe, expect, it, vi } from "vitest";
import { otpRetail } from "@/lib/services/numbers/otp-pricing";
import { checkMargin } from "@/lib/services/margin-guard";

afterEach(() => vi.unstubAllEnvs());
describe("OTP default pricing", () => {
  it("quotes expensive stocked services rather than locking them at the country floor", () => {
    vi.stubEnv("OTP_MARKUP_PERCENT", "");
    expect(otpRetail(1058, 2000)).toBe(2600);
    expect(otpRetail(1058, 250)).toBe(1058);
  });
  it("honours a higher configured gross-margin floor", () => {
    vi.stubEnv("OTP_MARKUP_PERCENT", "30");
    vi.stubEnv("MIN_MARGIN_RATIO", "0.4");
    const price = otpRetail(1000, 2000);
    expect(price).toBe(3334);
    expect(checkMargin(price!, 2000).ok).toBe(true);
  });
  it("never quotes missing costs, invalid configuration or overflow", () => {
    expect(otpRetail(1058, null)).toBeNull();
    expect(otpRetail(1058, 2_147_483_647)).toBeNull();
    vi.stubEnv("OTP_MARKUP_PERCENT", "invalid");
    expect(otpRetail(1058, 500)).toBeNull();
  });
});
