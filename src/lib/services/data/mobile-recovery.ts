import "server-only";
import { ORDER_PROVIDERS } from "../order-providers";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, walletReservations as holds } from "@/db/schema";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";
import { isClubkonnectConfigured } from "@/lib/providers/clubkonnect";
import { mobileLookup } from "./mobile-supplier";
import { recoverMobileOrder } from "./mobile-wallet";

/** One bounded lookup batch. The check timestamp is also the cross-worker
 * cooldown. Commit it before networking; a crash cannot strand a row forever. */
export async function sweepMobileOrders() {
  if (process.env.CLUBKONNECT_RECOVERY_ENABLED !== "true" || financialActionsUnavailable() || isPreviewDatabase()) {
    return { ok: true, detail: "skipped: mobile recovery disabled" };
  }
  if (!isClubkonnectConfigured()) return { ok: false, detail: "mobile lookup unavailable" };
  const batch = await db.transaction(async tx => {
    const rows = await tx.select({ id: orders.id, amount: orders.amount }).from(orders)
      .innerJoin(holds, and(eq(holds.orderId, orders.id), eq(holds.userId, orders.userId),
        eq(holds.requestId, orders.requestId), eq(holds.amount, orders.amount), eq(holds.service, orders.service),
        eq(holds.fingerprint, orders.requestIntent), eq(holds.status, "held")))
      .where(and(eq(orders.provider, ORDER_PROVIDERS.mobile), inArray(orders.service, ["airtime", "data"]),
        eq(orders.status, "processing"), isNull(orders.refundedAt), eq(orders.reference, orders.providerRequestId),
        sql`${orders.createdAt} < now() - interval '5 minutes'`,
        sql`(${orders.refundCheckedAt} is null or ${orders.refundCheckedAt} < now() - interval '15 minutes')`))
      .orderBy(sql`${orders.refundCheckedAt} asc nulls first`, orders.createdAt, orders.id)
      .limit(4).for("update", { of: orders, skipLocked: true });
    if (rows.length) await tx.update(orders).set({ refundCheckedAt: sql`now()` })
      .where(inArray(orders.id, rows.map(row => row.id)));
    return rows;
  });
  const results = await Promise.all(batch.map(row =>
    recoverMobileOrder(row.id, mobileLookup(row.amount, 4000)).catch(() => "review")));
  const delivered = results.filter(status => status === "delivered").length;
  const unresolved = results.filter(status => status !== "delivered" && status !== "not_pending").length;
  return { ok: unresolved === 0, detail: `checked ${batch.length}, delivered ${delivered}, unresolved ${unresolved}` };
}
