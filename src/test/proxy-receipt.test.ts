import { describe, expect, it } from "vitest";
import { validProxyReceipt } from "@/lib/services/proxies/receipt";
import type { FleexaProxySlot } from "@/lib/providers/fleexa";

const slot: FleexaProxySlot = { id: "slot-1", status: "purchased", country: "US", amountPaid: 580, currency: "NGN", proxyType: 2, extractRequired: true, expiresAt: null, credentials: null };
const expected = { cost: 580, quantity: 1, country: "US", proxyType: 2 };
const receipt = { currency: "NGN", amountPaid: 580, slots: [slot] };
describe("proxy purchase receipt evidence", () => {
  it("accepts a matching unextracted slot", () => expect(validProxyReceipt(receipt, expected)).toBe(true));
  it.each([
    { id: "invalid/id" }, { country: "GB" }, { proxyType: 3 }, { status: "expired" as const },
    { expiresAt: "invalid" }, { expiresAt: "2000-01-01T00:00:00Z" }, { currency: "USD" },
  ])("withholds conflicting slot %j", changes => {
    expect(validProxyReceipt({ ...receipt, slots: [{ ...slot, ...changes }] }, expected)).toBe(false);
  });
  it("rejects duplicate supplier IDs even when the count matches", () => {
    expect(validProxyReceipt({ ...receipt, slots: [slot, slot] }, { ...expected, quantity: 2 })).toBe(false);
  });
  it("rejects mismatched quantity and cost", () => {
    expect(validProxyReceipt(receipt, { ...expected, quantity: 2 })).toBe(false);
    expect(validProxyReceipt(receipt, { ...expected, cost: 581 })).toBe(false);
  });
});
