import "server-only";
import { checkMargin } from "../margin-guard";
import { formatDecimalUnits } from "./contract";

/** Both inputs have four decimal places. Round once, on the basket. */
export function digitalRetail(id: string, wholesale: bigint, fx: bigint) {
  const raw = process.env.DIGITAL_MARKUP_PERCENT_BY_ID;
  let markup = 40;
  if (raw) {
    try {
      const rules = JSON.parse(raw);
      if (!rules || typeof rules !== "object" || Array.isArray(rules)) return null;
      if (Object.hasOwn(rules, id)) markup = rules[id];
    } catch { return null; }
  }
  if (!Number.isInteger(markup) || markup < 0 || markup > 400 || wholesale <= BigInt(0) || fx <= BigInt(0)) return null;
  const cost = wholesale * fx;
  const divisor = BigInt(10_000_000_000);
  const amount = Number((cost * BigInt(100 + markup) + divisor - BigInt(1)) / divisor);
  if (amount > 2_147_483_647 || !checkMargin(amount, Number(cost) / 1e8).ok) return null;
  return { amount, wholesaleTotal: formatDecimalUnits(wholesale) };
}
