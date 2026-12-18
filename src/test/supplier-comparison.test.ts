import { it, expect } from "vitest";
import { accountPairs, travelTerms } from "@/lib/admin/supplier-comparison";
import type { MarketplaceListing } from "@/lib/services/accounts/marketplace-suppliers";

const a = { slug: "p2:1", available: true, title: "Mail US", warrantyDays: 2, stock: 5, minQuantity: 1, maxQuantity: 5, priceUsd: "0.125001" } as MarketplaceListing;
const b = { ...a, slug: "p1:2", priceUsd: "0.125002" };
it("compares single-unit costs without rounding away fractional cents", () => {
  expect(accountPairs([a,b,b])).toEqual([{a,b,difference:-1}]);
  for (const change of [{stock:0},{title:"Mail UK"},{minQuantity:2},{warrantyDays:0},{available:false}]) {
    expect(accountPairs([a,{...b,...change}])).toEqual([]);
  }
});
it("does not equate different data units or unknown validity", () => {
  expect(travelTerms("2GB of data", "7 days")).toBe("2 GB · 7 days");
  expect(travelTerms("2MB of data", "7 days")).toBeNull();
  expect(travelTerms("2GB of data", "7 hours")).toBeNull();
});
