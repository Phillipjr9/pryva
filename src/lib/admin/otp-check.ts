import { otpRoute } from "@/lib/services/numbers/otp-route";
import "server-only";
import { otpOfferPublicId, readOtpOffersForSupplier } from "@/lib/services/numbers/otp-suppliers";
import { bitcallOtpItemsForCountry, otpPlanDiagnostics } from "@/lib/services/numbers/otp-catalog";
import { salesPaused } from "@/lib/services/sales-controls";

// Read inventory only. Bypass stale snapshots without reserving a number.
export async function checkNigeriaOtp() {
  const read = await readOtpOffersForSupplier(otpRoute(), "ng", "Nigeria", 12000, "checkout");
  if (read.errorCode === "INVALID_API_KEY") return "Access rejected. Check the key pair and IP restrictions.";
  if (read.errorCode === "RATE_LIMITED" || read.errorCode === "LOCAL_RATE_BUDGET") return "Rate limited. Retry later.";
  if (read.degraded === "funding") return "Funding issue reported. Check balance.";
  if (read.errorCode === "SERVICE_RESPONSE_INVALID") return "Conflicting or invalid catalogue data. Country and offer details cannot be confirmed.";
  if (read.stale) return "Stale catalogue. Availability unconfirmed.";
  if (read.errorCode || read.partial || read.degraded) return "Incomplete catalogue. Availability unconfirmed.";
  if (!read.offers.length) return "No Nigeria offers returned. Stock and checkout unconfirmed.";
  const paused = await salesPaused("otp");
  const items = bitcallOtpItemsForCountry(read.offers, "ng", "Nigeria", !paused);
  const selectable = items.filter(item => item.action);
  const eligible = selectable.length;
  const stocked = selectable.filter(item => item.stock != null && item.stock > 0);
  const unknown = selectable.filter(item => item.stock == null).length;
  const summary = `Nigeria: ${items.length} listings · ${eligible} selectable.`;
  const candidates = read.offers.filter(offer => offer.stock == null || offer.stock > 0);
  const count = (reason: "amount" | "currency" | "conversion") => candidates.filter(offer => offer.pricingIssue === reason).length;
  const diagnostics = [
    otpPlanDiagnostics("ng", read.offers),
    `Sold out: ${read.offers.length - candidates.length}.`,
    `Unusable price: ${count("amount")} · Missing currency: ${count("currency")} · Conversion unavailable: ${count("conversion")}.`,
  ];
  if (eligible) {
    const lines = [summary + " Balance and fulfilment not verified.",
      `Selectable listings: ${stocked.length} with reported stock · ${unknown} with unknown stock.`];
    // Catalogue cards are sorted independently of the provider response. Match
    // by opaque ID, not by position or app name (one app can have many pools).
    const costs = new Map<string, number | null>();
    for (const offer of read.offers) {
      if (offer.supplier !== otpRoute() || offer.country.toLowerCase() !== "ng") continue;
      const id = otpOfferPublicId("ng", offer.ref, offer.app);
      costs.set(id, costs.has(id) ? null : offer.costNgn);
    }
    const prices = stocked.flatMap(item => {
      const cost = costs.get(item.id);
      if (!cost || !Number.isFinite(cost) || cost <= 0 || !item.price || !Number.isFinite(item.price) || item.price < cost) return [];
      return [{ cost, retail: item.price }];
    }).sort((a, b) => a.cost - b.cost);
    const lowest = prices[0];
    if (lowest) {
      const money = (amount: number) => `₦${amount.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
      lines.push(`Lowest comparable stocked offer: estimated cost ${money(lowest.cost)} · retail ${money(lowest.retail)} · difference before fees ${money(lowest.retail - lowest.cost)}.`);
    }
    return [...lines, ...diagnostics].join("\n");
  }
  if (paused) return `${summary} Sales paused or controls unavailable.`;
  return [summary, ...diagnostics].join("\n");
}
