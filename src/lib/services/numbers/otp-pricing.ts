import "server-only";
import { checkMargin, configuredFloor } from "@/lib/services/margin-guard";

// Default to a 30% cost markup, keeping the country price as a minimum.
// Invalid explicit settings must not weaken the floor.
export function otpRetail(base: number, cost: number | null): number | null {
  const markup = process.env.OTP_MARKUP_PERCENT?.trim() || "30";
  const minimum = process.env.OTP_MIN_PROFIT_NGN?.trim() || "0";
  const step = process.env.OTP_ROUND_NGN?.trim() || "1";
  if (!cost || !Number.isSafeInteger(cost) || cost < 1 || !/^\d{1,3}$/.test(markup) ||
      !/^\d{1,6}$/.test(minimum) || !/^[1-9]\d{0,3}$/.test(step)) return null;
  const marginFloor = Math.ceil(cost / (1 - configuredFloor()));
  const target = Math.max(base, marginFloor, cost + Number(minimum), cost + Math.ceil(cost * Number(markup) / 100));
  const price = Math.ceil(target / Number(step)) * Number(step);
  return price <= 2_147_483_647 && checkMargin(price, cost).ok ? price : null;
}
