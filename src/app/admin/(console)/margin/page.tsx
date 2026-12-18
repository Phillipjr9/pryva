import { dailySales, salesCsv, salesPeriods, servicePerformance } from "@/lib/admin/sales-periods";
import { otpCostChanges } from "@/lib/admin/otp-cost-changes";
import { requireAdmin } from "@/lib/identity/auth";
import { db } from "@/db";
import { orders, referrals } from "@/db/schema";
import { configuredFloor } from "@/lib/services/margin-guard";
import { desc, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * Estimated contribution per product.
 *
 * Selling prices are a markup on planned wholesale costs, so the honest question
 * is not "what margin did we set" but "what margin did we actually make". Each
 * records a supplier amount when available, though some services use quotes.
 * eSIM costs are pre-purchase estimates and are excluded from realised margin.
 *
 * Refunded orders are treated asymmetrically on purpose: their revenue is
 * excluded but their cost is kept, because we really did buy that unit and then
 * gave the money back. Counting a refund as cost-free would flatter every plan
 * that fails often -- exactly the plans most worth noticing.
 *
 * Admin-only. Wholesale cost must never reach a customer-facing surface.
 */

/** Bounded so a large order history cannot make this page unrenderable. */
const WINDOW = 2000;

type Row = {
  slug: string;
  name: string;
  units: number;
  revenue: number;
  rewards: number;
  cost: number;
  refunds: number;
  unknownCost: number;
};

function naira(value: number): string {
  return `₦${Math.round(value).toLocaleString("en-NG")}`;
}

export default async function AdminMarginPage() {
  await requireAdmin();

  const recent = await db
    .select({
      createdAt: orders.createdAt,
      intent: orders.requestIntent,
      region: orders.region,
      sms6: sql<boolean>`(${orders.provider} = 'fleexa' and ${orders.providerRequestId} like 'sms6:%' and ${orders.service} = 'numbers')`,
      slug: orders.productSlug,
      service: orders.service,
      name: orders.productName,
      amount: orders.amount,
      cost: orders.providerCostNgn,
      status: orders.status,
      refunded: orders.refundedAt,
      supplierReturn: orders.supplierRefundObservedAt,
      reward: sql<number>`(select coalesce(sum(${referrals.rewardAmount}),0) from ${referrals}
        where ${referrals.qualifyingOrderId} = "orders"."id" and ${referrals.status} = 'credited')`.mapWith(Number),
    })
    .from(orders)
    .orderBy(desc(orders.createdAt))
    .limit(WINDOW);

  const now = new Date();
  const days = dailySales(recent, now, WINDOW);
  const week = days.slice(-7);
  const peak = Math.max(1, ...week.map(day => day.sales));
  const performance = servicePerformance(recent);
  const changes = otpCostChanges(recent);
  const bySlug = new Map<string, Row>();
  let unresolved = 0;
  let excludedRewards = 0;
  for (const order of recent) {
    const refunded = !!order.refunded || order.status === "refunded";
    if (!refunded && !["active", "delivered", "expired"].includes(order.status)) {
      unresolved++;
      excludedRewards += order.reward ?? 0;
      continue;
    }
    const slug = order.slug ?? "unknown";
    const key = JSON.stringify([order.service, slug]);
    const row = bySlug.get(key) ?? {
      slug,
      name: order.name ?? slug,
      units: 0,
      revenue: 0,
      rewards: 0,
      cost: 0,
      refunds: 0,
      unknownCost: 0,
    };

    // The eSIM amount is a quote converted before purchase, not a confirmed
    // charge or verified funding cost. Do not present it as realised margin.
    if (typeof order.cost === "number" && order.cost > 0 && order.service !== "esim") {
      row.units += 1;
      row.cost += order.cost;
      row.rewards += order.reward ?? 0;
      if (refunded) row.refunds++;
      else row.revenue += order.amount;
    } else {
      excludedRewards += order.reward ?? 0;
      row.unknownCost += 1;
    }
    bySlug.set(key, row);
  }

  const floor = configuredFloor();
  const rows = [...bySlug.entries()]
    .map(([key, row]) => {
      const margin = row.revenue - row.cost - row.rewards;
      const ratio = row.revenue > 0 ? margin / row.revenue : null;
      return { key, ...row, margin, ratio };
    })
    .sort((a, b) => (a.ratio ?? 0) - (b.ratio ?? 0));

  const measurable = rows.filter((row) => row.units > 0);
  const unmeasurable = rows.filter((row) => row.units === 0);
  const totals = measurable.reduce(
    (acc, row) => ({
      revenue: acc.revenue + row.revenue,
      cost: acc.cost + row.cost,
      rewards: acc.rewards + row.rewards,
      units: acc.units + row.units,
    }),
    { revenue: 0, cost: 0, units: 0, rewards: 0 },
  );
  const totalRatio = totals.revenue > 0 ? (totals.revenue - totals.cost - totals.rewards) / totals.revenue : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-ink">Estimated contribution</h1>
        <p className="mt-1 text-sm text-ink-2">
          Recorded costs can include supplier quotes. eSIM estimates are excluded until actual costs
          can be verified. After credited referrals, before fees and overhead. Review threshold: {(floor * 100).toFixed(0)}%.
        </p>
      </div>

      <p className="text-sm text-ink-2">Supplier refund confirmations in the latest {recent.length} orders: {recent.filter(row => row.supplierReturn).length}. Amounts not verified or deducted from costs. Older orders may lack this evidence.</p>
      <section className="space-y-3">
        <h2 className="font-semibold">Sales by order date · Lagos time</h2>
        <div className="grid gap-3 lg:grid-cols-3">
          {salesPeriods(recent, now, WINDOW).map(period => (
            <article key={period.label} className="rounded-xl border border-line bg-white p-4 text-sm">
              <h3 className="font-semibold">{period.label} · {period.count} orders</h3>
              {period.partial && <p className="text-amber-900">Partial · latest {WINDOW} orders only</p>}
              <dl className="mt-3 space-y-2">
                {Object.entries({ Sales: period.sales, Refunds: period.refunds, "Recorded costs": period.costs,
                  "Referral credits": period.rewards, "Estimated contribution": period.contribution }).map(([label, value]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-1"><dt>{label}</dt><dd className="font-semibold">{value === null ? "—" : naira(value)}</dd></div>
                ))}
              </dl>
              {period.missing > 0 && <p className="mt-2 text-amber-900">Missing usable costs: {period.missing}</p>}
            </article>
          ))}
        </div>
        <p className="text-meta text-ink-2">Weeks start Monday. Full refunds reduce the original sale period. Recorded costs stay included because supplier reimbursements are not verified. These figures exclude processing fees and overhead. They are not net profit.</p>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Daily sales · last 7 days</h2>
          <a className="btn btn-ghost" download={`PryvaLogs-sales-${days[29].label}.csv`}
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(salesCsv(days))}`}>Download 30-day CSV</a>
        </div>
        <p className="text-meta text-ink-2">Lagos dates · today so far. Bar length shows sales before refunds. Orange marks the refunded portion. Partial days reflect only the latest {WINDOW} orders.</p>
        {week.map(day => <div key={day.label} className="space-y-1">
          <div className="flex flex-wrap justify-between gap-2 text-meta">
            <span>{day.label}{day.partial && " · Partial"}</span>
            <span>{day.partial && !day.count ? "Outside report window" : `${naira(day.sales)} sales · ${naira(day.refunds)} refunded`}</span>
          </div>
          <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-lav-100">
            <div className="relative h-full bg-lav-700" style={{ width: `${100 * day.sales / peak}%` }}>
              <div className="absolute right-0 h-full bg-orange-500" style={{ width: `${day.sales ? 100 * day.refunds / day.sales : 0}%` }}/>
            </div>
          </div>
        </div>)}
      </section>

      {performance.length > 0 && <section className="space-y-2">
        <h2 className="font-semibold">Service earnings and refunds</h2>
        <p className="text-meta text-ink-2">Latest {recent.length.toLocaleString("en-NG")} orders reviewed. Ranked by estimated contribution, highest first. Refund rates include orders without usable costs; those services are unranked.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {performance.map(row => (
            <article key={row.service} className="rounded-xl border border-line bg-white p-4 text-sm">
              <h3 className="font-semibold capitalize">{row.service.replaceAll("-", " ")}</h3>
              {row.contribution === null ? <p>Unranked · {row.missing} missing costs</p> :
                <p className={row.contribution < 0 ? "font-semibold text-rose-700" : "font-semibold text-ink"}>{naira(row.contribution)}</p>}
              <p>{row.refunds} of {row.orders} refunded ({(100 * row.refundRate).toFixed(1)}%)</p>
            </article>
          ))}
        </div>
      </section>}

      <p className="text-sm text-ink-2">Excluded: {unresolved} unsettled or unsuccessful orders, {rows.reduce((n, r) => n + r.unknownCost, 0)} without usable costs. Referral credits on excluded orders: {naira(excludedRewards)}.</p>
      {measurable.length === 0 ? (
        <div className="rounded-xl border border-line bg-white/70 p-5 text-sm text-ink-2">
          <p className="font-semibold text-ink">No measured margin yet.</p>
          <p className="mt-1.5 leading-relaxed">
            Orders need a usable cost record before they can be measured here. eSIM pre-purchase
            estimates are excluded because the final supplier and funding costs are unverified.
            {recent.length > 0
              ? ` ${recent.length} recent order(s) have no usable cost in this report.`
              : " No orders yet."}
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "Orders measured", value: totals.units.toLocaleString("en-NG") },
              { label: "Recorded costs", value: naira(totals.cost) },
              { label: "Referral credits", value: naira(totals.rewards) },
              { label: "Contribution", value: naira(totals.revenue - totals.cost - totals.rewards) },
              { label: "Revenue", value: naira(totals.revenue) },
              {
                label: "Blended margin",
                value: totalRatio === null ? "—" : `${(totalRatio * 100).toFixed(1)}%`,
              },
            ].map((tile) => (
              <div key={tile.label} className="rounded-xl border border-line bg-white/70 p-4">
                <p className="text-meta font-semibold uppercase tracking-[0.14em] text-ink-3">
                  {tile.label}
                </p>
                <p className="mt-1 text-lg font-semibold text-ink">{tile.value}</p>
              </div>
            ))}
          </div>

          {changes.length > 0 && <section className="space-y-2 rounded-xl border border-amber-300 bg-white p-4 text-sm">
            <h2 className="font-semibold">Fleexa OTP · {changes.length} cost alerts</h2>
            <p>Up to 20 alerts from the last two priced, non-refunded purchases per offer in this report. Recorded costs may be quotes, not live prices. Gross excludes fees and rewards.</p>
            {changes.slice(0, 20).map(item => <p key={item.intent}>
              <strong>{item.name} · {item.region}</strong> · Cost {naira(item.previous)} → {naira(item.cost)} · Retail {naira(item.amount)} · Gross {naira(item.amount - item.cost)}
              {item.belowFloor && <strong className="text-rose-700"> · Below current floor</strong>}
            </p>)}
          </section>}
          <div className="overflow-x-auto rounded-xl border border-line bg-white/70">
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-meta uppercase tracking-[0.12em] text-ink-3">
                  <th className="px-3 py-2.5 font-semibold">Product</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Orders</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Revenue</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Cost</th>
                  <th>Rewards</th><th>Contribution</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Margin</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Refunds</th>
                </tr>
              </thead>
              <tbody>
                {measurable.map((row) => {
                  const below = row.ratio === null || row.ratio < floor;
                  return (
                    <tr key={row.key} className="border-b border-line/60 last:border-0">
                      <td className="px-3 py-2.5">
                        <span className="font-medium text-ink">{row.name}</span>
                        <span className="ml-2 text-meta text-ink-3">{row.slug}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-2">{row.units}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-2">
                        {naira(row.revenue)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-2">
                        {naira(row.cost)}
                      </td>
                      <td className="text-right">{naira(row.rewards)}</td>
                      <td className="text-right">{naira(row.margin)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-meta font-semibold tabular-nums ${
                            below ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {row.ratio === null ? "—" : `${(row.ratio * 100).toFixed(1)}%`}
                        </span>
                        {below && <span className="ml-1.5 text-meta text-red-600">below floor</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-2">{row.refunds}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {unmeasurable.length > 0 && (
            <p className="text-meta text-ink-3">
              {unmeasurable.length} product(s) have orders but no usable cost in this report:{" "}
              {unmeasurable.map((row) => row.slug).join(", ")}.
            </p>
          )}
          <p className="text-meta text-ink-3">
            Aggregated from the {recent.length} most recent orders. Refunds count their cost but not
            their revenue.
          </p>
        </>
      )}
    </div>
  );
}
