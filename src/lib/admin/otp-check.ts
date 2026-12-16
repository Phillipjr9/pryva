import "server-only";
import { readOtpOffersForSupplier } from "@/lib/services/numbers/otp-suppliers";
import { bitcallOtpItemsForCountry } from "@/lib/services/numbers/otp-catalog";
import { salesPaused } from "@/lib/services/sales-controls";

// Read inventory only. Bypass stale snapshots without reserving a number.
export async function checkNigeriaOtp() {
  const read = await readOtpOffersForSupplier("bitcall", "ng", "Nigeria", 12000, "checkout");
  if (read.errorCode === "INVALID_API_KEY") return "Access rejected. Check the key pair and IP restrictions.";
  if (read.errorCode === "RATE_LIMITED" || read.errorCode === "LOCAL_RATE_BUDGET") return "Rate limited. Retry later.";
  if (read.degraded === "funding") return "Funding issue reported. Check balance.";
  if (read.errorCode || read.partial || read.degraded) return "Incomplete catalogue. Availability unconfirmed.";
  if (!read.offers.length) return "No Nigeria offers returned. Stock and checkout unconfirmed.";
  const paused = await salesPaused("otp");
  const items = bitcallOtpItemsForCountry(read.offers, "ng", "Nigeria", !paused);
  const eligible = items.filter(item => item.action).length;
  return `Nigeria: ${items.length} listings · ${eligible} selectable. ${paused ? "Sales paused or controls unavailable." : !eligible ? "Check plan, stock, exchange rates and margins." : "Balance and fulfilment not verified."}`;
}
