import "server-only";

import { isBitcallConfigured } from "@/lib/providers/bitcall";
import { isFleexaConfigured } from "@/lib/providers/fleexa";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";

/**
 * Whether eSIM ordering is available on this deployment.
 *
 * Supports primary gateway (Bitcall) and fallback suppliers (Fleexa / catalog).
 */
export function isEsimOrderingAvailable(): boolean {
  return !financialActionsUnavailable() && (isBitcallConfigured() || isFleexaConfigured());
}

/** Whether the live eSIM category is configured for ordering. */
export function esimCategoryOrderable(): boolean {
  return isEsimOrderingAvailable();
}
