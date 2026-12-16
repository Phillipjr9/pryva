import "server-only";
import { fulfilmentIntent } from "./fulfillment";
import { FOXRELOAD_PROVIDER } from "./order-providers";
import { publicCodeId } from "./foxreload/code-offers";
import { publicTopupId } from "./foxreload/topup-offers";
import { publicEsimId } from "./foxreload/esim-offers";

/** Navigate only. Never reuse a quote, recipient, credentials or request ID. */
export function reorderLink(order: {
  provider: string | null; service: string; productSlug: string; status: string; refundedAt: Date | null;
}, productId?: string) {
  if (order.status !== "delivered" || order.refundedAt) return null;
  if (order.provider === FOXRELOAD_PROVIDER) {
    if (order.productSlug === "telegram-stars") return "/dashboard/telegram-stars";
    if (!productId) return null;
    switch (order.productSlug) {
      case "digital-code": return `/dashboard/digital-codes?product=${publicCodeId(productId)}`;
      case "foxreload-esim": return `/dashboard/digital-esims?product=${publicEsimId(productId)}`;
      case "direct-topup":
      case "login-topup": return `/dashboard/digital-topups?product=${publicTopupId(productId)}`;
      default: return null;
    }
  }
  return null;
}

/** Browse only: never turn an existing rental ID into a new purchase. */
export function newRentalLink(slug: string) {
  const intent = fulfilmentIntent(slug);
  const query = new URLSearchParams({ category: "numbers", rentals: "1" });
  if (intent?.kind === "rental") query.set("country", intent.country);
  return `/dashboard/services?${query}`;
}
