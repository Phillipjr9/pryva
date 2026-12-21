type Sale = { createdAt: Date; status: string; refunded: Date | null; amount: number; cost: number | null; reward: number; service: string };

// Lagos is UTC+1 year-round. Attribute subsequent refunds to the original sale.
export function salesPeriods(rows: Sale[], now: Date, limit: number) {
  const hour = 3600000, day = 24 * hour;
  const local = new Date(now.getTime() + hour);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - hour;
  const periods = [
    { label: "Today", start: today },
    { label: "Week to date", start: today - ((local.getUTCDay() + 6) % 7) * day },
    { label: "Month to date", start: today - (local.getUTCDate() - 1) * day },
  ];
  return periods.map(({ label, start }) => summarize(rows, limit, label, start, now.getTime()));
}

export function dailySales(rows: Sale[], now: Date, limit: number) {
  const day = 86400000;
  const today = Math.floor((now.getTime() + 3600000) / day) * day - 3600000;
  return Array.from({ length: 30 }, (_, i) => {
    const start = today - (29 - i) * day;
    const label = new Date(start + 3600000).toISOString().slice(0, 10);
    return summarize(rows, limit, label, start, Math.min(start + day - 1, now.getTime()));
  });
}

export function salesCsv(days: ReturnType<typeof dailySales>) {
  return ["Lagos order date,Coverage,Orders,Sales NGN,Refunds NGN,Recorded costs NGN,Referral credits NGN,Missing costs,Estimated contribution NGN before fees and overhead",
    ...days.map(d => [d.label, d.partial ? "Partial" : "Through report time", d.count, d.sales, d.refunds, d.costs, d.rewards, d.missing, d.contribution ?? ""].join(","))
  ].join("\r\n");
}

function summarize(rows: Sale[], limit: number, label: string, start: number, end: number) {
    let sales = 0, refunds = 0, costs = 0, rewards = 0, missing = 0, count = 0;
    for (const row of rows) {
      if (!row.createdAt || row.createdAt.getTime() < start || row.createdAt.getTime() > end) continue;
      const refunded = !!row.refunded || row.status === "refunded";
      if (!refunded && !["active", "delivered", "expired"].includes(row.status)) continue;
      count++;
      sales += row.amount;
      if (refunded) refunds += row.amount;
      rewards += row.reward ?? 0;
      if (row.service === "esim" || !row.cost || row.cost < 0) missing++;
      else costs += row.cost;
    }
    const partial = rows.length >= limit && rows[rows.length - 1].createdAt.getTime() >= start;
    return { label, partial, count, sales, refunds, costs, rewards, missing,
      contribution: missing || partial || !count ? null : sales - refunds - costs - rewards };
}

/** Keep unknown-cost orders in refund rates, but never rank partial earnings. */
export function servicePerformance(rows: Sale[]) {
  const groups = new Map<string, { orders: number; refunds: number; missing: number; contribution: number }>();
  for (const row of rows) {
    const refunded = !!row.refunded || row.status === "refunded";
    if (!refunded && !["active", "delivered", "expired"].includes(row.status)) continue;
    const group = groups.get(row.service) ?? { orders: 0, refunds: 0, missing: 0, contribution: 0 };
    group.orders++;
    if (refunded) group.refunds++;
    if (!row.cost || row.cost < 0 || row.service === "esim") group.missing++;
    else group.contribution += (refunded ? 0 : row.amount) - row.cost - (row.reward ?? 0);
    groups.set(row.service, group);
  }
  return [...groups].map(([service, group]) => ({ ...group, service,
    contribution: group.missing ? null : group.contribution,
    refundRate: group.refunds / group.orders,
  })).sort((a, b) => Number(a.contribution === null) - Number(b.contribution === null) ||
    (b.contribution ?? 0) - (a.contribution ?? 0) || a.service.localeCompare(b.service));
}
