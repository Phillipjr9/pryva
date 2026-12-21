import type { MarketplaceListing } from "@/lib/services/accounts/marketplace-suppliers";
import { usdMicros } from "@/lib/payments/supplier-money";

// A matching title is a lead for manual review, never authority to substitute.
export function accountPairs(rows: MarketplaceListing[]) {
  const groups = new Map<string, Map<string, MarketplaceListing>>();
  for (const row of rows) {
    const source = row.slug.split(":")[0];
    if (!["p1", "p2"].includes(source) || !row.available || !row.stock || row.stock < 1 || row.minQuantity !== 1 || row.maxQuantity < 1 || !row.title.trim() || !(usdMicros(row.priceUsd) > 0)) continue;
    const key = JSON.stringify([row.title.trim().replace(/\s+/g, " ").toLowerCase(), row.warrantyDays, row.fulfilment]);
    const group = groups.get(key) ?? new Map<string, MarketplaceListing>();
    const old = group.get(source);
    if (!old || usdMicros(old.priceUsd) > usdMicros(row.priceUsd)) group.set(source, row);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(group => {
    const a = group.get("p2"), b = group.get("p1");
    if (!a || !b) return [];
    const difference = usdMicros(a.priceUsd) - usdMicros(b.priceUsd);
    return [{ a, b, difference }];
  }).sort((a,b) => Math.abs(b.difference) - Math.abs(a.difference));
}

export function travelTerms(data: string, validity: string) {
  const gb = /^(\d+(?:\.\d+)?)\s*GB of data$/i.exec(data);
  const days = /^(\d+) days?$/i.exec(validity);
  return gb && days && +gb[1] > 0 && +days[1] > 0 ? `${+gb[1]} GB · ${+days[1]} days` : null;
}
