import { accountReadRateLimiter, rateLimitRefusal } from "@/lib/platform/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { withdrawals } from "@/db/schema";
import { eq, desc, sql } from "drizzle-orm";
import { requireAuthApi } from "@/lib/identity/auth";
import { reconcileUserInFlightWithdrawals } from "@/lib/payments/payouts";

export const dynamic = "force-dynamic";

/**
 * GET /api/wallet/withdraw/history
 * Get user's withdrawal history
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthApi();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const refusal = rateLimitRefusal(await accountReadRateLimiter(`withdrawal-history:${user.id}`));
    if (refusal) return refusal;

    const { searchParams } = new URL(request.url);
    const pageText = searchParams.get("page") ?? "1";
    const limitText = searchParams.get("limit") ?? "20";
    if (!/^\d{1,5}$/.test(pageText) || !/^\d{1,3}$/.test(limitText)) return NextResponse.json({ error: "Invalid pagination" }, { status: 400 });
    const page = Number(pageText);
    const limit = Number(limitText);
    if (page < 1 || page > 10_000 || limit < 1 || limit > 100) return NextResponse.json({ error: "Invalid pagination" }, { status: 400 });
    const offset = (page - 1) * limit;

    // Reconcile user's in-flight withdrawals on history fetch
    try {
      await reconcileUserInFlightWithdrawals(user.id);
    } catch {
      // Non-blocking for reading history
    }

    // Get user's withdrawals
    const userWithdrawals = await db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.userId, user.id))
      .orderBy(desc(withdrawals.createdAt), desc(withdrawals.id))
      .limit(limit)
      .offset(offset);

    // Get total count
    const [countResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(withdrawals)
      .where(eq(withdrawals.userId, user.id));

    const total = Number(countResult?.count || 0);

    return NextResponse.json({
      ok: true,
      withdrawals: userWithdrawals.map((w) => ({
        id: w.id,
        reference: w.reference,
        amount: w.amount,
        fee: w.fee,
        bankName: w.bankName,
        accountNumber: w.accountNumber,
        accountName: w.accountName,
        status: w.status,
        failureReason: w.failureReason,
        createdAt: w.createdAt,
        processedAt: w.processedAt,
        completedAt: w.completedAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Failed to fetch withdrawal history:", error);
    return NextResponse.json(
      { error: "Failed to fetch withdrawal history" },
      { status: 500 }
    );
  }
}
