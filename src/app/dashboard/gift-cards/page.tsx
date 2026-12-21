import type { Metadata } from "next";
import { requireUser } from "@/lib/identity/auth";
import { GiftCardsManager } from "./GiftCardsManager";

export const metadata: Metadata = { title: "Previous wallet credit", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Direct legacy access only: never issue new cards or hide previously purchased value. */
export default async function LegacyCreditPage() {
  const user = await requireUser("/dashboard/gift-cards");
  return <div className="space-y-5"><div className="rounded-xl border border-line bg-white p-5"><h1 className="text-xl font-semibold text-ink">Previously issued wallet credit</h1><p className="mt-2 text-sm leading-6 text-ink-2">New cards are no longer available. Existing codes can still be redeemed and previous purchases viewed here.</p></div><GiftCardsManager user={user} brandSalesEnabled={false} initialTab="redeem" redemptionOnly /></div>;
}
