import "server-only";
import { readJsonWithLimit } from "@/lib/platform/request-body";

// Official API host documented at clubkonnect.com/APIParaGetDataBundleV1.
// Credentials must never be sent to the browser or included in logged errors.
const HOST = "https://www.nellobytesystems.com";
export function isClubkonnectConfigured(): boolean {
  return Boolean(process.env.CLUBKONNECT_USER_ID?.trim() && process.env.CLUBKONNECT_API_KEY?.trim());
}

export class ClubkonnectError extends Error {
  constructor() {
    super("Mobile data supplier is temporarily unavailable.");
    this.name = "ClubkonnectError";
  }
}

type Row = Record<string, unknown>;
function row(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
}

export type ClubkonnectOutcome = "delivered" | "cancelled" | "pending";
export function clubkonnectOutcome(payload: unknown): ClubkonnectOutcome {
  const value = row(payload);
  const code = String(value.statuscode ?? value.statusCode ?? "");
  const status = String(value.orderstatus ?? value.status ?? "").toUpperCase();
  // 201 and 299 can say ORDER_COMPLETED without confirming actual delivery.
  if (code === "200" && status === "ORDER_COMPLETED") return "delivered";
  // 521 is ambiguous: already completed/cancelled/refunded. Reconcile manually.
  if (/^5\d\d$/.test(code) && code !== "521" && status === "ORDER_CANCELLED") return "cancelled";
  return "pending";
}

export async function queryClubkonnectRequest(requestId: string, timeoutMs = 20_000): Promise<unknown> {
  // Legacy holds only. No catalogue, funding or submission endpoints remain.
  if (!/^MOB-[a-f0-9]{28}$/.test(requestId) || !isClubkonnectConfigured()) throw new ClubkonnectError();
  const url = new URL("/APIQueryV1.asp", HOST);
  url.searchParams.set("UserID", process.env.CLUBKONNECT_USER_ID!.trim());
  url.searchParams.set("APIKey", process.env.CLUBKONNECT_API_KEY!.trim());
  url.searchParams.set("RequestID", requestId);
  try {
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(Math.min(timeoutMs, 20_000)) });
    if (!response.ok) throw new ClubkonnectError();
    return await readJsonWithLimit(response, 2 * 1024 * 1024);
  } catch {
    // Never propagate URLs containing credentials.
    throw new ClubkonnectError();
  }
}
