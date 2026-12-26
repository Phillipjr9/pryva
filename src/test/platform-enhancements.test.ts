import { describe, expect, it } from "vitest";
import { formatForeignEstimate } from "@/lib/services/currency-reference";
import { LOYALTY_LEVELS, loyaltyLevelForOrders, loyaltyPriceNgn } from "@/lib/services/loyalty-policy";

describe("Currency Reference Converter", () => {
  it("converts NGN amounts to estimated USD, EUR, and GBP accurately", () => {
    // ₦1,600 at 1600 NGN/USD = $1.00
    expect(formatForeignEstimate(1600, "USD")).toBe("≈ $1.00");
    // ₦1,323 at 1600 NGN/USD ≈ $0.83
    expect(formatForeignEstimate(1323, "USD")).toBe("≈ $0.83");
    // ₦17,500 at 1750 NGN/EUR = €10.00
    expect(formatForeignEstimate(17500, "EUR")).toBe("≈ €10.00");
    // ₦20,500 at 2050 NGN/GBP = £10.00
    expect(formatForeignEstimate(20500, "GBP")).toBe("≈ £10.00");
  });

  it("handles zero and negative amounts safely", () => {
    expect(formatForeignEstimate(0, "USD")).toBe("");
    expect(formatForeignEstimate(-100, "USD")).toBe("");
  });
});

describe("Loyalty Tiers & Rewards", () => {
  it("maps order counts to the correct tier names and perks", () => {
    const bronze = loyaltyLevelForOrders(0);
    expect(bronze?.name).toBe("Bronze");
    expect(bronze?.level).toBe(1);

    const silver = loyaltyLevelForOrders(5);
    expect(silver?.name).toBe("Silver");
    expect(silver?.level).toBe(2);
    expect(silver?.discountBasisPoints).toBe(50);

    const gold = loyaltyLevelForOrders(15);
    expect(gold?.name).toBe("Gold");
    expect(gold?.level).toBe(3);
    expect(gold?.discountBasisPoints).toBe(100);

    const platinum = loyaltyLevelForOrders(30);
    expect(platinum?.name).toBe("Platinum");
    expect(platinum?.level).toBe(4);
    expect(platinum?.discountBasisPoints).toBe(150);

    const diamond = loyaltyLevelForOrders(60);
    expect(diamond?.name).toBe("Diamond VIP");
    expect(diamond?.level).toBe(5);
    expect(diamond?.discountBasisPoints).toBe(200);
  });

  it("calculates discounts according to tier policy", () => {
    // ₦10,000 order for Diamond VIP (200 bps = 2% discount) -> ₦9,800
    const price = loyaltyPriceNgn({ undiscountedNgn: 10000, minimumNgn: 5000, eligibleOrders: 60 });
    expect(price).toBe(9800);
  });
});
