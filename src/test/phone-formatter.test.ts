import { describe, expect, it } from "vitest";
import { parsePhoneNumber } from "@/lib/platform/phone-formatter";

describe("phone number formatter", () => {
  it("formats 11-digit US numbers starting with 1 into (area) mid-last format", () => {
    const parsed = parsePhoneNumber("+11233456789");
    expect(parsed.isPhone).toBe(true);
    expect(parsed.countryCode).toBe("+1");
    expect(parsed.nationalDigits).toBe("1233456789");
    expect(parsed.formattedNational).toBe("(123) 345-6789");
    expect(parsed.fullE164).toBe("+11233456789");
  });

  it("formats 10-digit US numbers without leading 1 into (area) mid-last format", () => {
    const parsed = parsePhoneNumber("1233456789");
    expect(parsed.isPhone).toBe(true);
    expect(parsed.countryCode).toBe("+1");
    expect(parsed.nationalDigits).toBe("1233456789");
    expect(parsed.formattedNational).toBe("(123) 345-6789");
  });

  it("formats Nigerian phone numbers (+234)", () => {
    const parsed = parsePhoneNumber("+2348012345678");
    expect(parsed.isPhone).toBe(true);
    expect(parsed.countryCode).toBe("+234");
    expect(parsed.formattedNational).toBe("0801 234 5678");
  });

  it("formats UK phone numbers (+44)", () => {
    const parsed = parsePhoneNumber("+447123456789");
    expect(parsed.isPhone).toBe(true);
    expect(parsed.countryCode).toBe("+44");
    expect(parsed.formattedNational).toBe("07123 456789");
  });

  it("handles non-phone text gracefully", () => {
    const parsed = parsePhoneNumber("89860012345678901234"); // ICCID
    expect(parsed.isPhone).toBe(false);
    expect(parsed.formattedNational).toBe("89860012345678901234");
  });
});
