import { isSameOriginMutation } from "@/lib/platform/net";
import { and, eq, isNull, gt, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuthApi } from "@/lib/identity/auth";
import { db } from "@/db";
import { orders, proxySlots } from "@/db/schema";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { extractFleexaProxy } from "@/lib/providers/fleexa";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ id: string }> };
export async function POST(_request: Request, { params }: Context) {
  if (!isSameOriginMutation(_request)) return NextResponse.json({}, { status: 403 });
  const user = await requireAuthApi();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (financialActionsUnavailable()) return NextResponse.json({ error: "Proxy extraction is unavailable in this environment." }, { status: 503 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Proxy slot not found." }, { status: 404 });
  const eligible = () => db.select({ slot: proxySlots }).from(proxySlots).innerJoin(orders, eq(proxySlots.orderId, orders.id))
    .where(and(eq(proxySlots.id, id), eq(orders.userId, user.id), eq(orders.service, "proxies"), eq(orders.status, "active"), isNull(orders.refundedAt),
      or(isNull(proxySlots.expiresAt), gt(proxySlots.expiresAt, new Date())))).limit(1);
  const [slot] = await eligible();
  if (!slot) return NextResponse.json({ error: "Proxy slot not found." }, { status: 404 });
  if (slot.slot.status !== "purchased") return NextResponse.json({ error: "This proxy slot is no longer active." }, { status: 409 });
  try {
    const proxy = await extractFleexaProxy(slot.slot.providerSlotId, { country: slot.slot.country, proxyType: slot.slot.proxyType });
    if (proxy.status !== "active" || !proxy.credentials) return NextResponse.json({ error: "Credentials are not available for this slot." }, { status: 409 });
    const expiresAt = proxy.expiresAt ? new Date(proxy.expiresAt) : slot.slot.expiresAt;
    const [current] = await eligible();
    if (!current || current.slot.status !== slot.slot.status || (expiresAt && !(expiresAt.getTime() > Date.now()))) {
      return NextResponse.json({ error: "Slot unavailable. Refresh your slots." }, { status: 409 });
    }
    const [saved] = await db.update(proxySlots).set({ status: "active", expiresAt })
      .where(and(eq(proxySlots.id, id), eq(proxySlots.status, slot.slot.status))).returning({ id: proxySlots.id });
    if (!saved) return NextResponse.json({ error: "Refresh your slots." }, { status: 409 });
    return NextResponse.json({ ok: true, slot: { id, status: "active", expiresAt, credentials: proxy.credentials } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Proxy credentials could not be retrieved. Please try again." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
