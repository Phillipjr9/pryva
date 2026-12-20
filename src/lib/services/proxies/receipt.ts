import type { FleexaProxySlot } from "@/lib/providers/fleexa";

/** Receipt evidence only; this does not establish that a proxy can connect. */
export function validProxyReceipt(
  receipt: { currency: string; amountPaid: number; slots: FleexaProxySlot[] },
  expected: { cost: number; quantity: number; country: string; proxyType: number },
  now = Date.now(),
): boolean {
  const rows = receipt.slots;
  return receipt.currency === "NGN" && receipt.amountPaid === expected.cost &&
    rows.length === expected.quantity && new Set(rows.map((slot) => slot.id)).size === rows.length &&
    rows.every((slot) => /^[A-Za-z0-9_-]{1,100}$/.test(slot.id) && slot.country === expected.country &&
      slot.currency === "NGN" && slot.proxyType === expected.proxyType &&
      (slot.status === "purchased" || slot.status === "active") &&
      (!slot.expiresAt || (Number.isFinite(Date.parse(slot.expiresAt)) && Date.parse(slot.expiresAt) > now)));
}
