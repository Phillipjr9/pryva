import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { requireAuthApi } from "@/lib/identity/auth";
import { isSameOriginMutation } from "@/lib/platform/net";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const unavailable = (status: number) => new Response(null, { status, headers });

// Read only the stored delivery. Opening the dashboard never polls a supplier.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthApi();
  if (!user) return unavailable(401);
  if (!isSameOriginMutation(request)) return unavailable(403);
  const { id } = await params;
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) return unavailable(404);
  const [row] = await db.select({ address: orders.referenceCode, code: orders.otpCode, expires: orders.expiresAt })
    .from(orders).where(and(eq(orders.userId, user.id), eq(orders.id, id), isNull(orders.refundedAt),
      inArray(orders.service, ["numbers", "email-otp"]), inArray(orders.status, ["active", "delivered"]),
      gt(orders.expiresAt, new Date()))).limit(1);
  if (!row?.expires || row.expires.getTime() <= Date.now()) return unavailable(404);
  return Response.json({ address: row.address, code: row.code?.trim() || null }, { headers });
}
