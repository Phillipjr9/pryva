import { safeUnitCount } from "@/lib/services/service-units";

export const MAX_ACCOUNT_QUANTITY = 50;

type Inventory = { available: boolean; stock: number | null; minQuantity: number; maxQuantity: number };

export function accountStockStatus(row: Inventory) {
  if (!row.available) return "unavailable";
  const min = safeUnitCount(row.minQuantity), max = safeUnitCount(row.maxQuantity);
  if (!min || !max || max < min || min > MAX_ACCOUNT_QUANTITY) return "invalidLimits";
  const stock = safeUnitCount(row.stock);
  if (stock === null) return "unknown";
  if (stock < min) return "insufficient";
  return stock < 2 * min ? "lastBasket" : "ready";
}
