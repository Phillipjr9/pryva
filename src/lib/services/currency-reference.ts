/**
 * Approximate foreign currency reference converter for digital services.
 * Allows customers to see estimated USD, EUR, or GBP prices alongside Naira pricing.
 */

export type TargetCurrency = "USD" | "EUR" | "GBP";

const ESTIMATED_RATES: Record<TargetCurrency, { rateNgn: number; symbol: string }> = {
  USD: { rateNgn: 1600, symbol: "$" },
  EUR: { rateNgn: 1750, symbol: "€" },
  GBP: { rateNgn: 2050, symbol: "£" },
};

/** Convert whole NGN amount to estimated foreign currency formatted string */
export function formatForeignEstimate(
  amountNgn: number,
  currency: TargetCurrency = "USD",
  customRateNgn?: number
): string {
  if (!Number.isFinite(amountNgn) || amountNgn <= 0) return "";
  const info = ESTIMATED_RATES[currency] ?? ESTIMATED_RATES.USD;
  const rate = customRateNgn && customRateNgn > 0 ? customRateNgn : info.rateNgn;
  const converted = amountNgn / rate;

  const formatted =
    converted < 1
      ? converted.toFixed(2)
      : converted < 100
        ? converted.toFixed(2)
        : Math.round(converted).toLocaleString("en-US");

  return `≈ ${info.symbol}${formatted}`;
}
