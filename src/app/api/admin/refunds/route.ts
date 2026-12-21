import { reverseUnusedReferral } from "@/lib/payments/referral-reversal";
import { isVercelPreview } from "@/lib/platform/financial-environment";
import { randomBytes } from "node:crypto";
import { authorizeAdminApi } from "@/lib/identity/admin-auth";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { orders, users, walletReservations, walletTransactions } from "@/db/schema";
import { eq, and, inArray, isNull, ne, sql } from "drizzle-orm";
import { logger } from "@/lib/platform/logger";
import { flagReconciliation } from "@/lib/services/reconciliation";
import { recordAdminAction } from "@/lib/admin/admin-audit";
import { scheduleWalletEmails } from "@/lib/email/schedule-wallet-emails";
import { closeHoldForRefund } from "@/lib/payments/reservations";
import { closeMatchingRefundHold } from "@/lib/payments/refund-hold";
import { isJsonRequest, readJsonWithLimit, RequestBodyTooLargeError } from "@/lib/platform/request-body";
import { isSameOriginMutation } from "@/lib/platform/net";

export const dynamic = "force-dynamic";

class UnpaidOrderError extends Error {}

// GET /api/admin/refunds - List orders eligible for refund or with pending refunds
export async function GET(request: NextRequest) {
  try {
    const access = await authorizeAdminApi(request);
    if (access.response) return access.response;

    const { searchParams } = request.nextUrl;
    const status = searchParams.get("status") || "pending"; // pending, processed, all

    let query = db.select().from(orders);

    if (status === "pending") {
      query = query.where(
        and(
          sql`${orders.status} = 'failed'`,
          sql`${orders.refundedAt} IS NULL`
        )
      ) as typeof query;
    } else if (status === "processed") {
      query = query.where(sql`${orders.refundedAt} IS NOT NULL`) as typeof query;
    }

    const refundOrders = await query.limit(100);

    return NextResponse.json({
      ok: true,
      orders: refundOrders.map((o) => ({
        id: o.id,
        reference: o.reference,
        userId: o.userId,
        productName: o.productName,
        amount: o.amount,
        status: o.status,
        refundedAt: o.refundedAt,
        createdAt: o.createdAt,
      })),
      count: refundOrders.length,
    });
  } catch (error) {
    logger.error("Failed to fetch refunds", { error });
    return NextResponse.json({ error: "Failed to fetch refunds" }, { status: 500 });
  }
}

// POST /api/admin/refunds - Process a refund manually
export async function POST(request: NextRequest) {
  // These are the most privileged mutations in the app: they move real money out
  // and edit accounts. Cookie-based admin sessions make them a CSRF target, so
  // the origin is checked before authorization -- failing fast also avoids
  // telling an unauthenticated cross-origin caller anything about the account.
  if (!isSameOriginMutation(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  try {
    const access = await authorizeAdminApi(request);
    if (access.response) return access.response;
    if (isVercelPreview()) return NextResponse.json({ error: "Refunds are unavailable in preview" }, { status: 503 });

    if (!isJsonRequest(request)) return NextResponse.json({ error: "Expected JSON" }, { status: 415 });
    let body: unknown;
    try {
      body = await readJsonWithLimit(request, 2_048);
    } catch (error) {
      return NextResponse.json({ error: "Invalid request body" }, { status: error instanceof RequestBodyTooLargeError ? 413 : 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    const { orderId, reason, reconciliationConfirmed } = body as { orderId?: unknown; reason?: unknown; reconciliationConfirmed?: unknown };
    if (typeof orderId !== "string" || !/^[a-z0-9-]{1,64}$/i.test(orderId)) {
      return NextResponse.json({ error: "Order ID required" }, { status: 400 });
    }
    if (reason !== undefined && (typeof reason !== "string" || reason.length > 180)) {
      return NextResponse.json({ error: "Invalid reason" }, { status: 400 });
    }
    if (reconciliationConfirmed === true && (typeof reason !== "string" || !reason.trim())) {
      return NextResponse.json({ error: "A reconciliation reason is required" }, { status: 400 });
    }

    const result = await db.transaction(async (tx) => {
      const [order] = await tx.update(orders)
        .set({ refundedAt: new Date(), status: "refunded" })
        // A supplier request may still be in flight. Only reconcile/refund it
        // after it has left processing and its provider outcome is verified.
        .where(and(
          eq(orders.id, orderId), isNull(orders.refundedAt),
          ne(orders.status, "refunded"), ne(orders.status, "processing"),
          reconciliationConfirmed === true ? undefined : ne(orders.status, "review"),
        ))
        .returning();
      if (!order) return null;
      if (!Number.isSafeInteger(order.amount) || order.amount <= 0) throw new Error("Invalid order amount");
      // Review claims for numbers and schedules can also be uncharged. Never
      // create wallet money unless this exact order has a matching debit.
      const [debit] = await tx.select({ id: walletTransactions.id }).from(walletTransactions).where(and(
        eq(walletTransactions.orderId, order.id), eq(walletTransactions.userId, order.userId),
        eq(walletTransactions.type, "debit"), eq(walletTransactions.amount, order.amount),
      )).limit(1);
      // A delivered-but-unsettled order has no debit row yet; its funds are still
      // committed by a wallet hold. Refunding it is allowed only if that hold is
      // closed in the same transaction, or the credit would be funded twice and
      // the parked hold would later charge an order already marked refunded.
      const [hold] = debit
        ? [null]
        : await tx.select({ id: walletReservations.id }).from(walletReservations).where(and(
            eq(walletReservations.orderId, order.id),
            inArray(walletReservations.status, ["held", "review"]),
          )).limit(1);
      if (!debit && !hold) throw new UnpaidOrderError();

      const [user] = await tx.update(users)
        .set({ walletBalance: sql`${users.walletBalance} + ${order.amount}` })
        .where(eq(users.id, order.userId))
        .returning({ balance: users.walletBalance });
      if (!user) throw new Error("Refund user not found");

      if (hold) await closeHoldForRefund({ tx, orderId: order.id });
      else await closeMatchingRefundHold({ tx, orderId: order.id, userId: order.userId, amount: order.amount });

      await tx.insert(walletTransactions).values({
        userId: order.userId,
        orderId: order.id,
        type: "refund",
        amount: order.amount,
        balanceAfter: user.balance,
        description: typeof reason === "string" && reason.trim() ? reason.trim() : `Refund for order ${order.reference}`,
        reference: `REF-${randomBytes(12).toString("hex")}`,
      });
      return order;
    });

    if (!result) {
      return NextResponse.json({ error: "Order not found, already refunded, still processing, or requires confirmed reconciliation" }, { status: 409 });
    }
    const reversal = await reverseUnusedReferral(orderId).catch(() => "review");
    if (reversal === "review") logger.warn("Referral reversal needs review", { orderId });
    // This path credits the customer without releasing the unit upstream, so the
    // exposure has to be recorded the same way the customer-facing refund paths
    // record it: money returned and a number that may still be working.
    if (reconciliationConfirmed === true) await flagReconciliation(orderId);
    logger.info("Manual refund processed", { orderId, amount: result.amount, adminId: access.user.id });
    await recordAdminAction({
      actor: access.user,
      action: "order.refund",
      targetType: "order",
      targetId: result.id,
      summary:
        `Refunded ₦${result.amount.toLocaleString("en-NG")} for ${result.reference} (${result.productName})` +
        (typeof reason === "string" && reason.trim() ? ` — ${reason.trim()}` : "") +
        (reconciliationConfirmed === true ? " [reconciliation confirmed]" : ""),
    });
    scheduleWalletEmails();
    return NextResponse.json({ ok: true, message: "Refund processed successfully", referralReversal: reversal, refundAmount: result.amount });
  } catch (error) {
    if (error instanceof UnpaidOrderError) {
      return NextResponse.json({ error: "No matching order wallet debit was found. Reconcile the order and its payment before refunding." }, { status: 409 });
    }
    logger.error("Failed to process refund", { error });
    return NextResponse.json({ error: "Failed to process refund" }, { status: 500 });
  }
}
