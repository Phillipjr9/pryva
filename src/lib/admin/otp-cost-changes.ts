import { checkMargin } from "@/lib/services/margin-guard";

type Sample = { sms6: boolean; intent: string | null; name: string; region: string;
  amount: number; cost: number | null; status: string; refunded: Date | null };

// Newest first. Compare exact checkout selections, never just app names.
export function otpCostChanges(rows: Sample[]) {
  const latest = new Map<string, Sample & { cost: number }>();
  const compared = new Set<string>();
  const changes = [];
  for (const row of rows) {
    const key = row.intent;
    if (!row.sms6 || !key || key.endsWith(":generic") || compared.has(key) || row.refunded ||
        !["active", "delivered", "expired"].includes(row.status) || !row.cost || row.cost <= 0) continue;
    const current = latest.get(key);
    if (!current) { latest.set(key, { ...row, cost: row.cost }); continue; }
    compared.add(key);
    const increase = current.cost - row.cost;
    const belowFloor = !checkMargin(current.amount, current.cost).ok;
    if (increase > 0 || belowFloor) changes.push({ ...current, increase, previous: row.cost, belowFloor });
  }
  return changes.sort((a,b) => Number(b.belowFloor) - Number(a.belowFloor) || b.increase - a.increase);
}
