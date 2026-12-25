import { describe, expect, it } from "vitest";
import { findPlan } from "@/lib/services/catalog";
import { displayOrderDuration, isUndeliveredSingleNumber, SINGLE_NUMBER_DISPLAY_DURATION, SINGLE_NUMBER_WINDOW } from "@/lib/services/refund-policy";

describe("single-number duration", () => {
  it("shows an estimated expiry without changing the historical refund classification", () => {
    for (const slug of ["vn-ng", "vn-us", "vn-uk", "vn-ca", "vn-de", "vn-gh"]) {
      expect(findPlan(slug)?.duration).toBe(SINGLE_NUMBER_DISPLAY_DURATION);
    }
    expect(displayOrderDuration(SINGLE_NUMBER_WINDOW)).toBe(SINGLE_NUMBER_DISPLAY_DURATION);
    expect(isUndeliveredSingleNumber({ service: "numbers", duration: SINGLE_NUMBER_WINDOW, otpCode: null })).toBe(true);
    expect(isUndeliveredSingleNumber({ service: "numbers", duration: "Rent · 30 days", otpCode: null })).toBe(false);
    expect(isUndeliveredSingleNumber({ service: "numbers", duration: SINGLE_NUMBER_WINDOW, otpCode: "123456" })).toBe(false);
    expect(displayOrderDuration("30 days")).toBe("30 days");
  });
});
