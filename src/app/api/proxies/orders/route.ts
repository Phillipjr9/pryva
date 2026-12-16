import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuthApi } from "@/lib/identity/auth";
import { db } from "@/db";
import { orders, proxySlots } from "@/db/schema";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const user = await requireAuthApi();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (financialActionsUnavailable()) return NextResponse.json({ error: "Proxy orders are unavailable in this environment." }, { status: 503 });
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) return NextResponse.json({}, { status: 400 });
  const usable = sql`(${proxySlots.expiresAt} is null or ${proxySlots.expiresAt} > now())`;
  const rows = await db.select({
    available: sql<number>`count(*) filter (where ${proxySlots.status} = 'purchased' and ${usable}) over ()`.mapWith(Number),
    active: sql<number>`count(*) filter (where ${proxySlots.status} = 'active' and ${usable}) over ()`.mapWith(Number),
    id: proxySlots.id, country: proxySlots.country, state: proxySlots.state, proxyType: proxySlots.proxyType, status: proxySlots.status, expiresAt: proxySlots.expiresAt, createdAt: proxySlots.createdAt, orderId: orders.id, reference: orders.reference })
    .from(proxySlots).innerJoin(orders, eq(proxySlots.orderId, orders.id))
    .where(and(eq(orders.userId, user.id), eq(orders.service, "proxies"), eq(orders.status, "active"), isNull(orders.refundedAt)))
    .orderBy(desc(proxySlots.createdAt), desc(proxySlots.id)).limit(101).offset(offset);
  return NextResponse.json({ ok: true, available: rows[0]?.available ?? 0, active: rows[0]?.active ?? 0,
    next: rows.length > 100 ? offset + 100 : null,
    slots: rows.slice(0, 100).map(({ available: _available, active: _active, ...slot }) => slot) }, { headers: { "Cache-Control": "private, no-store" } });
}
