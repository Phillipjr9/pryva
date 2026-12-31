import { otpRoute } from "@/lib/services/numbers/otp-route";
import "server-only";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { blocked, type Lane, type Source } from "@/lib/services/sales-controls";
import { isSimJunoConfigured } from "@/lib/providers/simjuno";
import { isFiveSimConfigured } from "@/lib/providers/fivesim";
import { isFleexaConfigured } from "@/lib/providers/fleexa";
import { isSmmPanelConfigured } from "@/lib/providers/smm-panel";
import { isBulkaccConfigured } from "@/lib/providers/bulkacc";
import { isAccsZoneConfigured } from "@/lib/providers/accszone";
import { isMarketplaceCheckoutConfigured } from "@/lib/services/accounts/marketplace-policy";
import { paystackKeyMode } from "@/lib/payments/paystack";
import { resendConfigured } from "@/lib/email/resend-config";

/** Configuration only. Never export variable values or make a live probe. */
export function checkoutAudit(paused: readonly string[] | null) {
  const global: string[] = [];
  if (!persistentDatabaseConfigured()) global.push("Persistent database not configured");
  if (financialActionsUnavailable()) global.push("Financial actions disabled in this environment");
  if (!paused) global.push("Sales controls unreadable — check database permissions and migration 0049");
  const rows: { name: string; issues: string[] }[] = [];
  function add(name: string, lane: Lane, configured: boolean, source?: Source, extra: string[] = []) {
    const issues = [...extra];
    if (!configured) issues.push("Connection settings missing or invalid");
    if (paused && blocked(paused, lane, source)) issues.push(paused.includes(lane) ? "Service paused" : "Supplier paused");
    rows.push({ name, issues });
  }
  if (otpRoute() === "fivesim") add("5SIM.net · SMS OTP verification", "otp", isFiveSimConfigured(), "source:p1");
  else add("Fleexa · SMS OTP verification", "otp", isFleexaConfigured(), "source:fleexa");
  add("SimJuno · eSIM", "esim", isSimJunoConfigured(), "source:p1");
  add("Fleexa · rentals", "rentals", isFleexaConfigured());
  add("Fleexa · proxies", "proxies", isFleexaConfigured());
  add("SMM · social", "social", isSmmPanelConfigured());
  const account = !financialActionsUnavailable() && !isMarketplaceCheckoutConfigured() ? ["Marketplace checkout disabled — check primary feed or legacy opt-in"] : [];
  add("BulkAcc · backup", "accounts", isBulkaccConfigured(), "source:p1", account);
  add("AccsZone · primary", "accounts", isAccsZoneConfigured(), "source:p2", account);
  return { global, rows, payment: paystackKeyMode() ?? "missing", email: resendConfigured() };
}
