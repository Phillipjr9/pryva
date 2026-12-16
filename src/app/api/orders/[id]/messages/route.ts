import { and, eq, gt, isNull, like } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { requireAuthApi } from "@/lib/identity/auth";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { isSameOriginMutation } from "@/lib/platform/net";
import { createRateLimiter } from "@/lib/platform/rate-limit";
import { getFleexaRentalSms } from "@/lib/providers/fleexa";

const limit = createRateLimiter({ windowMs: 30_000, maxRequests: 1 });
const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => new Response(null, { status, headers });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthApi();
  if (!user) return fail(401);
  if (!isSameOriginMutation(request)) return fail(403);
  if (financialActionsUnavailable()) return fail(503);
  const { id } = await params;
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) return fail(404);
  const eligible = () => db.select({ rental: orders.providerRequestId, start: orders.createdAt }).from(orders)
    .where(and(eq(orders.userId, user.id), eq(orders.id, id), eq(orders.service, "numbers"),
      eq(orders.provider, "fleexa"), like(orders.productSlug, "rent-%"), eq(orders.status, "active"),
      gt(orders.expiresAt, new Date()), isNull(orders.refundedAt))).limit(1);
  const [order] = await eligible();
  if (!order?.rental) return fail(404);
  const budget = await limit(`rental-history:${user.id}:${id}`);
  if (!budget.allowed || budget.unavailable) return fail(budget.unavailable ? 503 : 429);
  try {
    const result = await getFleexaRentalSms(order.rental);
    const [current] = await eligible();
    if (current?.rental !== order.rental) return fail(404);
    // Never show undated messages or messages from a previous rental period.
    const now = Date.now();
    const messages = result.messages.flatMap(({ at, from, body, code }) => {
      if (!at || !/(Z|[+-]\d\d:?\d\d)$/i.test(at)) return [];
      const time = Date.parse(at);
      const text = body?.trim() || code?.trim();
      if (!text || !Number.isFinite(time) || time < current.start.getTime() || time > now) return [];
      return [{ time, sender: from?.slice(0, 80) || null, text: text.slice(0, 2000) }];
    }).sort((a, b) => b.time - a.time).slice(0, 20);
    return Response.json({ messages }, { headers });
  } catch { return fail(502); }
}
