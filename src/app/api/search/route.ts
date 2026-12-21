import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { orders, walletTransactions } from "@/db/schema";
import { eq, and, or, ilike } from "drizzle-orm";
import { requireAuthApi } from "@/lib/identity/auth";
import { logger } from "@/lib/platform/logger";
import { accountReadRateLimiter, rateLimitRefusal } from "@/lib/platform/rate-limit";

export const dynamic = "force-dynamic";

/*
 * Search scans two user-owned tables with leading-wildcard `ILIKE`s
 * each. Nothing about that query can use an index, so it is the most expensive
 * read an ordinary account can ask for — and it is exactly what a search box
 * fires on every keystroke. A signed-in script with nothing but a free account
 * could therefore make the database do unbounded work. The budget is per
 * account and far above a person typing; the throttle sits after authentication
 * so an unauthenticated flood is refused by the 401 before it costs a bucket.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthApi();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const limit = await accountReadRateLimiter(`search:${user.id}`);
    const refused = rateLimitRefusal(limit, "You are searching too quickly. Please wait a moment.");
    if (refused) return refused;

    const { searchParams } = request.nextUrl;
    const query = searchParams.get("q")?.trim();
    const type = searchParams.get("type"); // orders, transactions, all

    if (!query || query.length < 2) {
      return NextResponse.json({ error: "Search query must be at least 2 characters" }, { status: 400 });
    }

    const searchQuery = `%${query}%`;
    const results: Record<string, unknown[]> = {};

    // Search orders
    if (!type || type === "all" || type === "orders") {
      const userOrders = await db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.userId, user.id),
            or(
              ilike(orders.productName, searchQuery),
              ilike(orders.reference, searchQuery),
              ilike(orders.service, searchQuery),
              ilike(orders.region, searchQuery)
            )
          )
        )
        .limit(20);

      results.orders = userOrders.map((o) => ({
        id: o.id,
        reference: o.reference,
        productName: o.productName,
        service: o.service,
        region: o.region,
        amount: o.amount,
        status: o.status,
        createdAt: o.createdAt,
      }));
    }

    // Search transactions
    if (!type || type === "all" || type === "transactions") {
      const userTransactions = await db
        .select()
        .from(walletTransactions)
        .where(
          and(
            eq(walletTransactions.userId, user.id),
            or(
              ilike(walletTransactions.description, searchQuery),
              ilike(walletTransactions.reference, searchQuery),
              ilike(walletTransactions.type, searchQuery)
            )
          )
        )
        .limit(20);

      results.transactions = userTransactions.map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        description: t.description,
        reference: t.reference,
        createdAt: t.createdAt,
      }));
    }

    const totalResults = Object.values(results).reduce((sum, arr) => sum + arr.length, 0);

    logger.info("Search performed", { userId: user.id, query, totalResults });

    return NextResponse.json({
      ok: true,
      query,
      results,
      totalResults,
    });
  } catch (error) {
    logger.error("Search failed", { error });
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
