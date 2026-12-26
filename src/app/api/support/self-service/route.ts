import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { orders, paymentTopups, users } from "@/db/schema";
import { requireAuthApi } from "@/lib/identity/auth";
import { isSameOriginMutation } from "@/lib/platform/net";
import { isJsonRequest, readJsonWithLimit } from "@/lib/platform/request-body";
import { reconcileTopUpPayment } from "@/lib/payments/topup-reconciliation";
import { processAutoRefunds } from "@/lib/services/auto-refund";
import { issueEmailVerification, rateLimitEmailVerification } from "@/lib/identity/email-verification";
import { logger } from "@/lib/platform/logger";
import { formatNaira } from "@/lib/services/catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await requireAuthApi();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Invalid origin." }, { status: 403 });
  if (!isJsonRequest(request)) return NextResponse.json({ error: "Expected JSON." }, { status: 415 });

  let body: { action?: string; [key: string]: unknown };
  try {
    body = (await readJsonWithLimit(request, 8_192)) as { action?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const action = body?.action;

  if (action === "reconcile_deposits") {
    try {
      const topups = await db
        .select()
        .from(paymentTopups)
        .where(eq(paymentTopups.userId, user.id))
        .orderBy(desc(paymentTopups.createdAt))
        .limit(5);

      if (topups.length === 0) {
        return NextResponse.json({
          ok: true,
          message: "No recent wallet deposits found to reconcile.",
          creditedCount: 0,
        });
      }

      let creditedCount = 0;
      let totalCredited = 0;
      const results = [];

      for (const topup of topups) {
        const result = await reconcileTopUpPayment({
          reference: topup.reference,
          userId: user.id,
          userEmail: user.email,
        });

        results.push({
          reference: topup.reference,
          amount: topup.amount,
          outcome: result.outcome,
        });

        if (result.outcome === "credited" && !result.duplicate) {
          creditedCount++;
          totalCredited += result.amount;
        }
      }

      const [updatedUser] = await db
        .select({ walletBalance: users.walletBalance })
        .from(users)
        .where(eq(users.id, user.id));

      if (creditedCount > 0) {
        return NextResponse.json({
          ok: true,
          message: `Successfully verified and credited ${creditedCount} deposit${creditedCount > 1 ? "s" : ""} totaling ${formatNaira(totalCredited)} to your wallet!`,
          creditedCount,
          totalCredited,
          newBalance: updatedUser?.walletBalance ?? user.walletBalance,
          results,
        });
      }

      return NextResponse.json({
        ok: true,
        message: "Scanned your latest deposits. All confirmed payments are already credited to your wallet balance.",
        creditedCount: 0,
        results,
      });
    } catch (error) {
      logger.error("Failed to reconcile deposits", { error, userId: user.id });
      return NextResponse.json({ error: "Unable to check deposits at this time. Please try again." }, { status: 500 });
    }
  }

  if (action === "process_refunds") {
    try {
      const outcome = await processAutoRefunds(20);
      const [updatedUser] = await db
        .select({ walletBalance: users.walletBalance })
        .from(users)
        .where(eq(users.id, user.id));

      if (outcome.refunded > 0) {
        return NextResponse.json({
          ok: true,
          message: `Processed ${outcome.refunded} eligible refund${outcome.refunded > 1 ? "s" : ""} for undelivered numbers! Funds have been returned to your wallet.`,
          refundedCount: outcome.refunded,
          newBalance: updatedUser?.walletBalance ?? user.walletBalance,
        });
      }

      return NextResponse.json({
        ok: true,
        message: "Scanned all your number orders. No overdue undelivered numbers are pending refund right now.",
        refundedCount: 0,
      });
    } catch (error) {
      logger.error("Failed to process auto refunds", { error, userId: user.id });
      return NextResponse.json({ error: "Unable to process refunds right now. Please try again." }, { status: 500 });
    }
  }

  if (action === "resend_verification") {
    try {
      const [account] = await db
        .select({ emailVerifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, user.id));

      if (account?.emailVerifiedAt) {
        return NextResponse.json({
          ok: true,
          message: "Your email address is already verified.",
          verified: true,
        });
      }

      const limit = await rateLimitEmailVerification(user.id);
      if (!limit.allowed) {
        return NextResponse.json({
          error: "A verification email was sent recently. Please wait a few minutes before requesting another.",
        }, { status: 429 });
      }

      await issueEmailVerification(user.id, user.email, user.name);
      return NextResponse.json({
        ok: true,
        message: `A fresh verification link has been sent to ${user.email}. Please check your inbox or spam folder.`,
        verified: false,
      });
    } catch (error) {
      logger.error("Failed to resend email verification", { error, userId: user.id });
      return NextResponse.json({ error: "Could not send verification email. Please try again." }, { status: 500 });
    }
  }

  if (action === "get_active_orders") {
    try {
      const activeRows = await db
        .select({
          id: orders.id,
          reference: orders.reference,
          productName: orders.productName,
          planLabel: orders.planLabel,
          amount: orders.amount,
          status: orders.status,
          otpCode: orders.otpCode,
          expiresAt: orders.expiresAt,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(and(eq(orders.userId, user.id), isNull(orders.refundedAt)))
        .orderBy(desc(orders.createdAt))
        .limit(5);

      return NextResponse.json({
        ok: true,
        orders: activeRows,
      });
    } catch (error) {
      logger.error("Failed to fetch active orders", { error, userId: user.id });
      return NextResponse.json({ error: "Could not load order details." }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
