import { otpRoute } from "@/lib/services/numbers/otp-route";
import "server-only";

import { SERVICES, type SaleRule, type ServiceId, type SupplierSource } from "@/lib/services/registry";
import { financialActionsBlocked, supplierConfigured } from "@/lib/services/service-config";
import { orderByReadiness, type ServiceReadinessEntry, type ServiceState } from "@/lib/services/service-states";

/**
 * What each family can do in *this* deployment, and the sentence to say about it.
 *
 * Identity (id, label) comes from the registry, and the admin console reads the
 * same configuration through `service-config.ts`. What lives here is the verdict
 * rule and the customer-facing copy — the two things that genuinely differ per
 * family.
 *
 * `DETAIL` is a `Record<ServiceId, …>`, so adding a service without deciding what
 * to tell a customer about it is a compile error rather than a card that renders
 * with no state. That is how the old fallback loop failed: it silently labelled
 * anything missing "Not connected".
 */

type Context = {
  preview: boolean;
  supplier: (source: SupplierSource) => boolean;
};

type Copy = (context: Context) => string;

const DETAIL: Record<ServiceId, Copy> = {
  verification: ({ supplier }) =>
    supplier(otpRoute())
      ? "Browse live app-specific number offers by destination. Each offer is checked again before purchase."
      : "Live app-specific offers are not connected, so verification orders cannot be placed.",
  social: ({ preview, supplier }) =>
    supplier("smm")
      ? "Ordering is configured; check each boost for current price and availability."
      : preview
        ? "Ordering is unavailable in this environment."
        : "The boosting panel is not connected, so nothing here can be ordered or charged.",
  numbers: ({ preview, supplier }) =>
    preview
      ? "Ordering is unavailable in this environment."
      : supplier(otpRoute())
        ? "Single-use OTP numbers are checked against live offers before purchase. Rentals remain on a separate catalogue."
        : "Single-use OTP ordering is not connected, so those plans cannot be bought.",
  esim: ({ preview, supplier }) =>
    preview
      ? "eSIM ordering is unavailable in this environment."
      : supplier("bitcall")
        ? "Some travel data plans are priced live and issued as an activation code; check each listing before ordering."
        : "Some travel data listings can be browsed, but ordering is not currently available for every plan.",
  proxies: ({ preview, supplier }) => preview
    ? "Proxy ordering is unavailable in this environment."
    : supplier("fleexa")
      ? "Live proxy plans and destinations are checked again before purchase; credentials are issued when each slot is extracted."
      : "The proxy supplier is not connected, so proxy orders cannot be placed.",
  email: ({ preview }) =>
    preview
      ? "The temporary inbox is unavailable in this environment."
      : "The temporary inbox is free and needs no order. Paid inbox durations are not mapped yet.",
  accounts: ({ preview, supplier }) =>
    supplier("marketplace")
      ? "Ordering is configured; listings and availability are checked when browsing and at checkout."
      : preview
        ? "Ordering is unavailable in this environment."
        : "Marketplace ordering is not connected, so there are no available listings to buy.",
  subscriptions: () => "Browse subscription listings; ordering depends on the individual product and may be paused.",
  games: () => "Browse games and game currency; ordering depends on the individual product and may be paused.",
  topups: () => "Browse account top-ups; ordering depends on the individual product and may be paused.",
  "gift-cards": () => "Browse digital vouchers; ordering depends on the individual product and may be paused.",
  prepaid: () => "Browse prepaid products and cards; these products are not currently available to order.",
  data: () => "Browse published Nigerian data plans and prices when available. Checkout and delivery are not connected yet.",
  tools: ({ preview, supplier }) =>
    supplier("fleexa")
      ? "Bulk orders buy the same units as a single order. Eligible schedules run nightly."
      : preview
        ? "Ordering is unavailable in this environment."
        : "Bulk and scheduled tools need deliverable plans before they can place anything.",
};

function stateFor(sale: SaleRule, context: Context): ServiceState {
  switch (sale.kind) {
    case "catalogue":
      return "preview";
    case "free":
      return context.preview ? "paused" : "free";
    case "supplier":
      return context.supplier(sale.source) ? "buy" : "unavailable";
    case "none":
      return "unavailable";
  }
}

export function readServiceReadiness(): ServiceReadinessEntry[] {
  const preview = financialActionsBlocked();
  const context: Context = {
    preview,
    // A provider key is not the whole story: the preview database refuses
    // financial actions, so nothing can be bought there whatever is configured.
    supplier: (source) => !preview && supplierConfigured(source),
  };

  const entries = SERVICES.map<ServiceReadinessEntry>(({ id, label, sale }) => {
    if (preview) return { id, label, state: "demo", detail: "This is a read-only preview. No purchases or payments can be made here." };
    const detail = DETAIL[id](context);
    if (id === "data" || id === "subscriptions") return { id, label, state: "preview", detail };
    if (id === "verification" || id === "numbers" && otpRoute() === "fleexa") return { id, label, state: context.supplier(otpRoute()) ? "buy" : "unavailable", detail };
    if (id === "numbers" && !context.supplier("bitcall") && context.supplier("fleexa")) {
      return { id, label, state: "buy", detail: "Eligible rental plans can be ordered. Single-use numbers are not connected." };
    }
    return { id, label, state: stateFor(sale, context), detail };
  });

  return orderByReadiness(entries);
}

export function readinessFor(id: ServiceId): ServiceReadinessEntry | null {
  return readServiceReadiness().find((entry) => entry.id === id) ?? null;
}
