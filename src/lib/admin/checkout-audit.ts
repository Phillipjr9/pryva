import { otpRoute } from "@/lib/services/numbers/otp-route";
import "server-only";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { blocked, type Lane, type Source } from "@/lib/services/sales-controls";
import { bitcallConfigurationIssues } from "@/lib/providers/bitcall";
import { isFleexaConfigured } from "@/lib/providers/fleexa";
import { isSmmPanelConfigured } from "@/lib/providers/smm-panel";
import { isBulkaccConfigured } from "@/lib/providers/bulkacc";
import { isAccsZoneConfigured } from "@/lib/providers/accszone";
import { isMarketplaceCheckoutConfigured } from "@/lib/services/accounts/marketplace-policy";
import { isClubkonnectConfigured } from "@/lib/providers/clubkonnect";
import { isFoxreloadConfigured } from "@/lib/providers/foxreload";
import { approvedCodeOffers } from "@/lib/services/foxreload/code-offers";
import { approvedEsimOffers } from "@/lib/services/foxreload/esim-offers";
import { approvedTopupOffers } from "@/lib/services/foxreload/topup-offers";
import { decimalUnits } from "@/lib/services/foxreload/contract";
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
  const bitcall = bitcallConfigurationIssues();
  if (otpRoute() === "fleexa") add("Fleexa · SMS OTP verification", "otp", isFleexaConfigured(), "source:fleexa");
  else add("Bitcall · SMS OTP verification", "otp", true, "source:bitcall", bitcall);
  add("Bitcall · eSIM", "esim", true, "source:bitcall", bitcall);
  add("Fleexa · rentals", "rentals", isFleexaConfigured());
  add("Fleexa · proxies", "proxies", isFleexaConfigured());
  add("SMM · social", "social", isSmmPanelConfigured());
  const account = !financialActionsUnavailable() && !isMarketplaceCheckoutConfigured() ? ["Marketplace checkout disabled — check primary feed or legacy opt-in"] : [];
  add("BulkAcc · backup", "accounts", isBulkaccConfigured(), "source:p1", account);
  add("AccsZone · primary", "accounts", isAccsZoneConfigured(), "source:p2", account);
  const env = process.env;
  const fx = env.FOXRELOAD_USD_NGN_RATE?.trim();
  const offers = approvedTopupOffers();
  for (const [label, lane, enabled, count] of [
    ["Codes", "codes", env.FOXRELOAD_CODES_ENABLED, approvedCodeOffers().length],
    ["eSIM", "esim", env.FOXRELOAD_ESIMS_ENABLED, approvedEsimOffers().length],
    ["Direct top-ups", "topups", env.FOXRELOAD_TOPUPS_ENABLED, offers.filter(o => o.deliveryType !== "login_topup").length],
    ["Login top-ups", "topups", env.FOXRELOAD_LOGIN_TOPUPS_ENABLED, offers.filter(o => o.deliveryType === "login_topup").length],
    ["Stars", "stars", env.FOXRELOAD_STARS_ENABLED, null],
  ] as const) {
    const issues = [];
    if (env.FOXRELOAD_IS_MOCK === "true") issues.push("Mock mode");
    if (enabled !== "true") issues.push("Sales flag off");
    if (count === 0) issues.push("No valid approved offers");
    if (fx && !decimalUnits(fx)) issues.push("Invalid manual exchange rate");
    const length = env.FOXRELOAD_INTENT_SECRET?.length ?? 0;
    if (lane === "topups" && (length < 32 || length > 1024)) issues.push("Intent secret missing or invalid");
    if (label === "Login top-ups" && env.FOXRELOAD_CLIENT_CODES_ENABLED !== "true") issues.push("Client codes off");
    add(`FoxReload · ${label}`, lane, isFoxreloadConfigured(), "source:foxreload", issues);
  }
  rows.push({ name: "ClubKonnect · data & airtime", issues: [isClubkonnectConfigured() ? "Settings present" : "Settings incomplete", "Public checkout not connected"] });
  return { global, rows, payment: paystackKeyMode() ?? "missing", email: resendConfigured() };
}
