/**
 * Loyalty policy only. This module is not connected to checkout or the wallet.
 * A future integration must establish a launch timestamp and verify each
 * service's fulfilment and refund states before computing an eligible count.
 */
export const LOYALTY_LEVELS = [
  { level: 1, name: "Bronze", minimumOrders: 0, discountBasisPoints: 0, perk: "Standard rates and full catalog access" },
  { level: 2, name: "Silver", minimumOrders: 5, discountBasisPoints: 50, perk: "0.5% volume discount on qualifying services" },
  { level: 3, name: "Gold", minimumOrders: 15, discountBasisPoints: 100, perk: "1.0% volume discount on qualifying services" },
  { level: 4, name: "Platinum", minimumOrders: 30, discountBasisPoints: 150, perk: "1.5% volume discount & priority routing" },
  { level: 5, name: "Diamond VIP", minimumOrders: 60, discountBasisPoints: 200, perk: "2.0% top-tier discount & 24/7 dedicated support" },
] as const;

export type LoyaltyLevel = {
  readonly level: number;
  readonly minimumOrders: number;
  readonly discountBasisPoints: number;
  readonly name?: string;
  readonly perk?: string;
};

/** Invalid or unknown counts are not evidence of a customer's level. */
export function loyaltyLevelForOrders(eligibleOrders: number): LoyaltyLevel | null {
  if (!Number.isSafeInteger(eligibleOrders) || eligibleOrders < 0) return null;
  return [...LOYALTY_LEVELS].reverse().find((level) => eligibleOrders >= level.minimumOrders) ?? null;
}

/**
 * A potential loyalty-only price in whole naira. The caller must supply the
 * undiscounted price and the independently verified floor for this exact order,
 * including any minimum charge. This cannot be stacked with another discount.
 * Compare the result with separately verified non-loyalty quotes at checkout.
 * A null result means the inputs could not be verified; never charge from it.
 */
export function loyaltyPriceNgn(input: {
  undiscountedNgn: number;
  minimumNgn: number;
  eligibleOrders: number;
}): number | null {
  const { undiscountedNgn, minimumNgn, eligibleOrders } = input;
  const level = loyaltyLevelForOrders(eligibleOrders);
  if (!level || !Number.isSafeInteger(undiscountedNgn) || undiscountedNgn <= 0 ||
      !Number.isSafeInteger(minimumNgn) || minimumNgn <= 0 || minimumNgn > undiscountedNgn) return null;
  // Round up to avoid granting more than the approved percentage; bigint avoids
  // floating-point rounding and intermediate overflow on valid integer inputs.
  const numerator = BigInt(undiscountedNgn) * BigInt(10_000 - level.discountBasisPoints);
  const discounted = Number((numerator + BigInt(9_999)) / BigInt(10_000));
  return Math.max(minimumNgn, discounted);
}
