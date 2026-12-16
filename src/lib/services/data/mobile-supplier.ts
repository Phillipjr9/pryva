import "server-only";
import { isClubkonnectConfigured, queryClubkonnectRequest, submitMobileRequest } from "@/lib/providers/clubkonnect";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { startMobile, type MobilePorts, type MobileIntent } from "./mobile-orders";
import { mobileWallet } from "./mobile-wallet";

/** Conservative candidate contract pending account-specific staging samples.
 * Retail belongs to the local order; never substitute it for airtime face value.
 * No reversal is inferred from a status string. */
export function mobileLookup(totalNgn: number, timeoutMs = 20_000): MobilePorts["lookup"] {
  return async requestId => {
    if (!/^MOB-[a-f0-9]{28}$/.test(requestId)) return null;
    const raw = await queryClubkonnectRequest(requestId, timeoutMs);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    if (r.requestid !== requestId || typeof r.mobilenetwork !== "string" || typeof r.mobilenumber !== "string" ||
        typeof r.orderstatus !== "string" || !["number", "string"].includes(typeof r.statuscode) ||
        r.statusCode !== undefined || r.status !== undefined) return null;
    const common = { network: r.mobilenetwork, phone: r.mobilenumber, totalNgn };
    let intent: MobileIntent;
    if (r.service === "data" && typeof r.dataplan === "string" && /^\d+$/.test(r.dataplan)) {
      intent = { ...common, kind: "data", product: r.dataplan };
    } else if (r.service === "airtime" && typeof r.amount === "string" && /^[1-9]\d{0,9}$/.test(r.amount) && r.dataplan === undefined) {
      intent = { ...common, kind: "airtime", amount: Number(r.amount) };
    } else return null;
    return { requestId, intent, payload: { statuscode: r.statuscode, orderstatus: r.orderstatus } };
  };
}

/** Never pass the browser's request body as a funding quote. */
export async function purchaseMobile(userId: string, requestId: string, intent: MobileIntent,
  freshQuote: (intent: MobileIntent) => Promise<Parameters<typeof startMobile>[1] | null>) {
  if (financialActionsUnavailable() || !isClubkonnectConfigured() || process.env.CLUBKONNECT_MOBILE_ENABLED !== "true") return "unavailable";
  const quote = await freshQuote(intent);
  if (!quote) return "unavailable";
  return startMobile(intent, quote, {
    ...mobileWallet(userId, requestId), submit: submitMobileRequest, lookup: mobileLookup(intent.totalNgn),
  });
}
