type Sale = { createdAt: Date; status: string; refunded: Date | null; amount: number; cost: number | null; reward: number; service: string };

// Lagos is UTC+1 year-round. Attribute subsequent refunds to the original sale.
export function salesPeriods(rows: Sale[], now: Date, limit: number) {
  const hour = 3600000, day = 24 * hour;
  const local = new Date(now.getTime() + hour);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - hour;
  return [
    { label: "Today", start: today },
    { label: "Week to date", start: today - ((local.getUTCDay() + 6) % 7) * day },
    { label: "Month to date", start: today - (local.getUTCDate() - 1) * day },
  ].map(({ label, start }) => {
    let sales = 0, refunds = 0, costs = 0, rewards = 0, missing = 0, count = 0;
    for (const row of rows) {
      if (!row.createdAt || row.createdAt.getTime() < start || row.createdAt > now) continue;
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
  });
}
