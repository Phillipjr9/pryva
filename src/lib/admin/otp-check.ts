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

/** Fresh, read-only app-specific diagnostic; no purchase, reservation or refund. */
export async function checkUsWhatsappOtp() {
  const read = await readOtpOffersForSupplier(otpRoute(), "us", "United States", 12000, "checkout");
  if (read.degraded === "funding") return "US WhatsApp: supplier funding issue reported. Availability unconfirmed.";
  if (read.errorCode === "RATE_LIMITED" || read.errorCode === "LOCAL_RATE_BUDGET") return "US WhatsApp: catalogue rate limited. Retry later.";
  if (read.errorCode || read.stale || read.partial || read.degraded) return "US WhatsApp: live catalogue could not be confirmed. Retry later.";
  const offers = read.offers.filter(offer => offer.supplier === otpRoute() && offer.country.toLowerCase() === "us" && offer.app?.trim().toLowerCase() === "whatsapp");
  if (!offers.length) return "US WhatsApp: no readable matching offers returned. This does not prove the supplier has no stock.";
  const paused = await salesPaused("otp");
  const items = bitcallOtpItemsForCountry(offers, "us", "United States", !paused);
  const selectable = items.filter(item => !!item.action).length;
  const soldOut = offers.filter(offer => offer.stock === 0).length;
  const priced = offers.filter(offer => offer.costNgn !== null && Number.isSafeInteger(offer.costNgn) && offer.costNgn > 0).length;
  return [
    `US WhatsApp: ${offers.length} readable offer${offers.length === 1 ? "" : "s"} · ${selectable} selectable · ${soldOut} reported sold out.`,
    `${priced} with a usable supplier price. ${paused ? "Sales are paused or sales controls are unavailable." : "Sales controls permit catalogue selection."}`,
    "Unreadable supplier rows may be omitted. Supplier balance, final checkout and delivery were not tested; availability and prices may change.",
  ].join("\n");
}
