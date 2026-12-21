import { describe, expect, it } from "vitest";
import { withdrawableBalance } from "@/lib/payments/withdrawable-balance";

describe("withdrawable balance display", () => {
  it("subtracts held funds and referral credit like the withdrawal check", () => {
    expect(withdrawableBalance({ balance: 8350, reserved: 1323, referral: 0, known: true })).toBe(7027);
    expect(withdrawableBalance({ balance: 8350, reserved: 1323, referral: 1000, known: true })).toBe(6027);
  });
  it("does not show a negative or unverified balance", () => {
    expect(withdrawableBalance({ balance: 100, reserved: 200, referral: 0, known: true })).toBe(0);
    expect(withdrawableBalance({ balance: 100, reserved: 0, referral: 0, known: false })).toBe(0);
    expect(withdrawableBalance({ balance: 100, reserved: NaN, referral: 0, known: true })).toBe(0);
  });
});
