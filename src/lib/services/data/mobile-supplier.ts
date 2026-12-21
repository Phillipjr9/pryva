import "server-only";
import { queryClubkonnectRequest } from "@/lib/providers/clubkonnect";
import { type MobilePorts, type MobileIntent } from "./mobile-orders";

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
