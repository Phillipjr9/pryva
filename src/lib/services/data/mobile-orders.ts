import "server-only";
import { checkMargin } from "../margin-guard";
import { clubkonnectOutcome } from "@/lib/providers/clubkonnect";

export type MobileIntent = {
  network: string;
  phone: string;
  totalNgn: number;
} & ({ kind: "data"; product: string } | { kind: "airtime"; amount: number });

/** From a fresh account-specific lookup, never the public plan snapshot. */
type FundingQuote = {
  intent: MobileIntent;
  costKobo: number;
  expiresAt: number;
  limits?: { min: number; max: number };
};

function sameIntent(a: MobileIntent, b: MobileIntent) {
  return a.network === b.network && a.phone === b.phone && a.totalNgn === b.totalNgn &&
    (a.kind === "data" ? b.kind === "data" && a.product === b.product : b.kind === "airtime" && a.amount === b.amount);
}

const positive = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647;
export function verifyMobileQuote(intent: MobileIntent, quote: FundingQuote, now: number) {
  if (!/^0[789][01]\d{8}$/.test(intent.phone) || !/^\d{1,12}$/.test(intent.network) ||
      !positive(intent.totalNgn) || !Number.isSafeInteger(quote.expiresAt) || quote.expiresAt <= now ||
      !sameIntent(intent, quote.intent) || !Number.isSafeInteger(quote.costKobo) ||
      !checkMargin(intent.totalNgn, quote.costKobo / 100).ok) return false;
  if (intent.kind === "data") return /^\d{1,32}$/.test(intent.product);
  const limits = quote.limits;
  return intent.kind === "airtime" && positive(intent.amount) && !!limits && positive(limits.min) &&
    positive(limits.max) && limits.min <= intent.amount && intent.amount <= limits.max;
}

export function mobileParameters(intent: MobileIntent, requestId: string) {
  const common = { RequestID: requestId, MobileNetwork: intent.network, MobileNumber: intent.phone };
  return intent.kind === "data" ? { ...common, DataPlan: intent.product } : { ...common, Amount: String(intent.amount) };
}

type Claim = { requestId: string; intent: MobileIntent };
export type MobilePorts = {
  // Atomic, user-scoped reserve + durable submission marker. Replays cannot win.
  reserveOnce(quote: FundingQuote): Promise<Claim | null>;
  submit(parameters: ReturnType<typeof mobileParameters>): Promise<void>;
  // Authenticated RequestID lookup only. Missing identity must return null.
  lookup(requestId: string): Promise<(Claim & { payload: unknown; reversalVerified?: boolean }) | null>;
  // Conditional transaction on the original hold; never credit an uncharged wallet.
  settleOnce(claim: Claim, action: "capture" | "release"): Promise<boolean>;
};

/** Recovery has no submission capability, even after a network timeout. */
export async function reconcileMobile(claim: Claim, ports: Pick<MobilePorts, "lookup" | "settleOnce">) {
  try {
    const result = await ports.lookup(claim.requestId);
    if (!result || result.requestId !== claim.requestId || !sameIntent(result.intent, claim.intent)) return "review";
    const outcome = clubkonnectOutcome(result.payload);
    if (outcome === "pending" || (outcome === "cancelled" && result.reversalVerified !== true)) return "review";
    return await ports.settleOnce(claim, outcome === "delivered" ? "capture" : "release") ? outcome : "review";
  } catch { return "review"; }
}

export async function startMobile(intent: MobileIntent, quote: FundingQuote, ports: MobilePorts) {
  if (!verifyMobileQuote(intent, quote, Date.now())) return "unavailable";
  const claim = await ports.reserveOnce(quote);
  if (!claim) return "not_claimed";
  if (!sameIntent(intent, claim.intent) || !/^[A-Za-z0-9_-]{1,100}$/.test(claim.requestId) || quote.expiresAt <= Date.now()) return "review";
  try { await ports.submit(mobileParameters(intent, claim.requestId)); }
  catch { /* A lost response does not establish failure. Query rather than retry. */ }
  return reconcileMobile(claim, ports);
}
