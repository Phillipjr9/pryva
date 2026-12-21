import { accountStockStatus } from "@/lib/services/accounts/stock";
import { checkMargin, configuredFloor } from "@/lib/services/margin-guard";
import { requireAdmin } from "@/lib/identity/auth";
import { combinedCatalog } from "@/lib/services/accounts/marketplace-suppliers";
import { priceMarketplaceListing } from "@/lib/services/accounts/marketplace-pricing";
import { readEsimCatalog } from "@/lib/services/esim/esim-catalog";
import { nigeriaTravelCosts } from "@/lib/providers/fleexa";
import { accountPairs, travelTerms } from "@/lib/admin/supplier-comparison";

export const dynamic = "force-dynamic";
const money = (n: number) => `₦${n.toLocaleString("en-NG", {maximumFractionDigits: 2})}`;
const card = "rounded-xl border border-line bg-white p-4 space-y-2";

export default async function Comparison() {
  await requireAdmin("/admin/comparison");
  const [accounts, bit, flea] = await Promise.all([
    combinedCatalog().catch(() => null), readEsimCatalog().catch(() => null), nigeriaTravelCosts().catch(() => null),
  ]);
  const rows = accounts?.listings ?? [];
  const pairs = accountPairs(rows);
  const plans = bit?.offers.filter(p => p.countries.length === 1 && /^(NG|Nigeria)$/i.test(p.countries[0]) && p.supportsVoice === false && p.supportsSms === false && p.includesPhoneNumber === false) ?? [];
  const terms = [...new Set(flea?.flatMap(p => p.terms ? [p.terms] : []) ?? [])];
  return <main className="space-y-4 text-sm">
    <h1 className="text-2xl font-semibold">Supplier cost comparison</h1>
    <p>Read only · Gross profit is retail less supplier cost, before fees and refunds. Gross margin floor: {Number((configuredFloor() * 100).toFixed(2))}%. No automatic supplier changes.</p>
    <section className={card}>
      <h2 className="text-lg font-semibold">Digital accounts</h2>
      <p>{accounts ? `${accounts.stale ? "Stale · " : ""}${accounts.partial ? "Partial · " : ""}${accounts.checkedAt}` : "Catalogue unavailable"}</p>
      <p>Listings in snapshot: AccsZone {rows.filter(r => r.slug.startsWith("p2:")).length} · BulkAcc {rows.filter(r => r.slug.startsWith("p1:")).length}</p>
      {(["p2:", "p1:"] as const).map(prefix => {
        const statuses = rows.filter(row => row.slug.startsWith(prefix)).map(accountStockStatus);
        if (!statuses.length) return null;
        const count = (status: ReturnType<typeof accountStockStatus>) => statuses.filter(item => item === status).length;
        return <p key={prefix}><strong>{prefix === "p2:" ? "AccsZone" : "BulkAcc"}</strong> · {count("ready")} stocked · {count("lastBasket")} only one minimum order left · {count("insufficient")} below minimum · {count("unknown")} unknown stock · {count("invalidLimits")} invalid limits · {count("unavailable")} unavailable</p>;
      })}
      <p>{pairs.length} potential matches. Showing up to 30 largest gaps for one in-stock unit with matching title, warranty and delivery type. Verify country, age and included credentials before choosing.</p>
    </section>
    {await Promise.all(pairs.slice(0,30).map(async ({a,b,difference}) => {
      const estimates = await Promise.all([a,b].map(async (best) => {
        const price = await priceMarketplaceListing({ unitPriceUsd: best.priceUsd, quantity: 1, categoryTitle: best.category ?? undefined, subcategoryTitle: best.subcategory ?? undefined }).catch(() => null);
        const label = best === a ? "AccsZone" : "BulkAcc";
        if (!price || price.fxSource === "fallback") return <p key={label}>{label}: unverified pricing · do not rely on this quote</p>;
        const cost = Math.ceil(price.exactCostNgn);
        const margin = checkMargin(price.totalNgn, cost);
        const room = price.totalNgn - Math.ceil(price.totalNgn * configuredFloor()) - cost;
        return <p key={label}>{label}: retail {money(price.totalNgn)} · FX {price.fxSource} · {margin.ok
          ? `gross ${money(margin.marginNgn)} (${(100 * margin.marginRatio).toFixed(1)}%) · cost can rise ${money(Math.max(0, room))} before breaching floor`
          : "Blocked by margin check"}</p>;
      }));
      return <section className={card} key={a.slug}>
        <h3 className="font-semibold break-words">{a.title}</h3>
        <p>AccsZone ${a.priceUsd} · BulkAcc ${b.priceUsd}</p>
        <p>{difference ? `${difference < 0 ? "AccsZone" : "BulkAcc"} lower by $${(Math.abs(difference)/1e6).toFixed(6)}` : "Same cost"}</p>
        {estimates}
      </section>;
    }))}
    <section className={card}>
      <h2 className="text-lg font-semibold">Nigeria · data-only travel eSIMs</h2>
      <p>Fleexa: {flea ? `${flea.length} priced on page one` : "unavailable"} · Bitcall: {bit ? `${plans.length} confirmed data-only plans · ${bit.partial ? "partial · " : ""}${bit.fetchedAt}` : "unavailable"}</p>
      <p>Lowest listed costs by allowance and duration. Check network, activation and fair-use rules separately. Missing terms are not matched.</p>
      {terms.map(term => {
        const f = Math.min(...(flea ?? []).filter(p => p.terms === term).map(p => p.cost));
        const b = Math.min(...plans.filter(p => travelTerms(p.dataLabel,p.validityLabel) === term).map(p => p.costNgn));
        return <p key={term}>{term} · Fleexa {money(f)} · Bitcall {Number.isFinite(b) ? money(b) : "no match"}</p>;
      })}
      {!terms.length && <p>No verified Fleexa allowance and duration pairs to compare.</p>}
    </section>
  </main>;
}
