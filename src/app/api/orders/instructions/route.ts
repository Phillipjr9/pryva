import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { orders, foxreloadQuotes } from "@/db/schema";
import { requireAuthApi } from "@/lib/identity/auth";
import { orderGuide } from "@/lib/services/default-instructions";
import { readInstructions } from "@/lib/services/instruction-store";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const user = await requireAuthApi();
  if (!user) return Response.json({}, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const ref = params.get("reference");
  if (!ref && params.get("kind") === "wallet") {
    return Response.json({ content: await readInstructions("wallet") }, { headers });
  }
  if (!ref || ref.length > 32) return Response.json({}, { status: 400, headers });
  // Resolve targeting from the buyer's own order. No routing data or credential fields leave the server.
  const [row] = await db.select({ service: orders.service, productSlug: orders.productSlug, status: orders.status,
    provider: orders.provider, refundedAt: orders.refundedAt, productId: foxreloadQuotes.productId })
    .from(orders).leftJoin(foxreloadQuotes, and(eq(foxreloadQuotes.orderId, orders.id), eq(foxreloadQuotes.userId, user.id)))
    .where(and(eq(orders.reference, ref), eq(orders.userId, user.id), isNull(orders.refundedAt))).limit(1);
  const kind = row && orderGuide(row);
  if (!kind || kind !== params.get("kind")) return Response.json({}, { status: 404, headers });
  const content = await readInstructions(kind, row.provider, row.productSlug, row.productId ?? undefined);
  return Response.json({ content }, { headers });
}
