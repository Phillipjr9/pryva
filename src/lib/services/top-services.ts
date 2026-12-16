import "server-only";
import { unstable_cache } from "next/cache";
import { and, count, gte, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { SERVICE_IDS, type ServiceId } from "./registry";

// Only aggregate service IDs leave the server. Do not rank individual buyers,
// quantities or spend. Suppress one-off purchases and use featured cards instead.
export function rankServices(rows: { category: string; requests: number }[]): ServiceId[] {
  return rows.filter(row => row.requests >= 2 && SERVICE_IDS.some(id => id === row.category))
    .sort((a, b) => b.requests - a.requests || a.category.localeCompare(b.category))
    .slice(0, 6).map(row => row.category as ServiceId);
}

const recentOrders = unstable_cache(async () => {
  const category = sql<string>`case
    when ${orders.service} = 'numbers' and ${orders.requestIntent} like '%:otp-%' then 'verification'
    when ${orders.service} = 'airtime' then 'data'
    when ${orders.service} = 'subscriptions' and ${orders.productSlug} in ('direct-topup','login-topup','telegram-stars') then 'topups'
    else ${orders.service} end`;
  const rows = await db.select({ category, requests: count() }).from(orders)
    .where(and(gte(orders.createdAt, sql`now() - interval '30 days'`), isNull(orders.refundedAt),
      inArray(orders.status, ["active", "delivered", "expired"])))
    .groupBy(category);
  return rankServices(rows);
}, ["marketplace-top-services-v1"], { revalidate: 3600 });

export async function topServices(): Promise<ServiceId[]> {
  if (!persistentDatabaseConfigured()) return [];
  try { return await recentOrders(); } catch { return []; }
}
