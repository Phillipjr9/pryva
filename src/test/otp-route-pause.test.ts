import { afterEach, describe, expect, it, vi } from "vitest";
import { otpRoute } from "@/lib/services/numbers/otp-route";
import { blocked } from "@/lib/services/sales-controls";
import { buyOtpNumber } from "@/lib/services/numbers/otp-suppliers";

afterEach(() => vi.unstubAllEnvs());
describe("paused Bitcall verification sales", () => {
  it.each(["", "fleexa", "bitcall", "BITCALL", " bitcall "])("keeps new verification on Fleexa with a legacy route value %j", (value) => {
    vi.stubEnv("OTP_SALES_ROUTE", value);
    expect(otpRoute()).toBe("fleexa");
  });
  it("refuses a stale Bitcall offer before making a supplier request", async () => {
    vi.stubEnv("OTP_SALES_ROUTE", "bitcall");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    try {
      await expect(buyOtpNumber({ supplier: "bitcall", ref: "old-offer", country: "ng", app: "Example", costNgn: 100, stock: 1 })).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      expect(fetcher).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it("keeps Fleexa's own pause control, separate from Bitcall eSIMs", () => {
    vi.stubEnv("OTP_SALES_ROUTE", "bitcall");
    expect(blocked(["source:fleexa"], "otp")).toBe(true);
    expect(blocked(["source:bitcall"], "otp")).toBe(false);
    expect(blocked(["source:bitcall"], "esim")).toBe(true);
  });
});
