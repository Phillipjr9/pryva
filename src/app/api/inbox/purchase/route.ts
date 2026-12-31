import { NextRequest, NextResponse } from "next/server";
import { requireAuthApi } from "@/lib/identity/auth";
import { isSameOriginMutation } from "@/lib/platform/net";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { apiRateLimiter } from "@/lib/platform/rate-limit";
import { readJsonWithLimit, RequestBodyTooLargeError } from "@/lib/platform/request-body";
import { buyFleexaEmail, isFleexaConfigured, listFleexaEmailProducts } from "@/lib/providers/fleexa";
import { db } from "@/db";
import { disposableInboxes, orders } from "@/db/schema";
import { makeReference } from "@/lib/payments/wallet";
import { reserveWallet, settleReservation, releaseReservation } from "@/lib/payments/reservations";
import { priceFromCost } from "@/lib/services/pricing";
import { checkMargin } from "@/lib/services/margin-guard";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";

function retail(costNgn: number | null): number | null {
  if (typeof costNgn !== "number" || !Number.isFinite(costNgn) || costNgn < 1) return null;
  const cost = Math.ceil(costNgn);
  const calculated = priceFromCost(cost, { service: "numbers" }).priceNgn;
  const target = Math.max(calculated, cost + 100);
  return checkMargin(target, cost).ok ? target : null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthApi();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Cross-origin request denied" }, { status: 403 });

    if (financialActionsUnavailable() || !isFleexaConfigured()) {
      return NextResponse.json({ error: "Paid email OTP is temporarily unavailable." }, { status: 503 });
    }

    const limit = await apiRateLimiter(`inbox-buy:${user.id}`);
    if (limit.unavailable) return NextResponse.json({ error: "Temporarily unavailable." }, { status: 503 });
    if (!limit.allowed) return NextResponse.json({ error: "Too many purchase requests. Try again shortly." }, { status: 429 });

    let body: { productId?: string; requestId?: string } = {};
    try {
      body = (await readJsonWithLimit(request, 4_096)) as typeof body;
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return NextResponse.json({ error: "Request body too large" }, { status: 413 });
      }
    }

    const productId = typeof body?.productId === "string" && body.productId.trim() ? body.productId.trim() : undefined;
    const requestId = typeof body?.requestId === "string" && body.requestId.trim() ? body.requestId.trim() : randomUUID();

    const products = await listFleexaEmailProducts();
    const product = productId ? products.find((p) => p.id === productId) : products[0];
    if (!product && productId) {
      return NextResponse.json({ error: "The selected email OTP product is unavailable." }, { status: 400 });
    }

    const costNgn = product?.priceNgn ?? 250;
    const priceNgn = retail(costNgn) ?? Math.max(350, costNgn + 100);

    const reservation = await reserveWallet({
      userId: user.id,
      requestId,
      service: "email-otp",
      amount: priceNgn,
      fingerprint: `email-otp:${product?.id ?? "generic"}:${priceNgn}`,
    });

    if (reservation.kind === "ineligible") {
      return NextResponse.json({ error: "This account cannot make purchases right now." }, { status: 403 });
    }
    if (reservation.kind === "insufficient") {
      return NextResponse.json({ error: "Insufficient wallet balance. Top up your wallet to buy Email OTP." }, { status: 402 });
    }
    if (reservation.kind === "conflict") {
      return NextResponse.json({ error: "A different purchase is already in progress with this request." }, { status: 409 });
    }

    let bought: Awaited<ReturnType<typeof buyFleexaEmail>>;
    try {
      bought = await buyFleexaEmail({ product: product?.id ?? undefined });
    } catch (error) {
      await db.transaction(async (tx) => {
        await releaseReservation({
          tx,
          userId: user.id,
          reservationId: reservation.reservationId,
          reason: "Email purchase upstream failed",
        });
      });
      return NextResponse.json({ error: "Could not purchase email OTP from provider. Try again shortly." }, { status: 502 });
    }

    const reference = makeReference("EML");
    const productName = product?.name ?? product?.domain ?? "Email OTP Inbox";
    const expiresAt = bought.expiresAt ? new Date(bought.expiresAt) : new Date(Date.now() + 24 * 60 * 60 * 1000);

    const { order, inbox, balance } = await db.transaction(async (tx) => {
      const [orderRow] = await tx.insert(orders).values({
        userId: user.id,
        reference,
        service: "email-otp",
        productSlug: product?.id ? `email-${product.id}` : "email-otp",
        productName,
        planLabel: product?.domain ? `@${product.domain.replace(/^@/, "")}` : "Email verification",
        region: "Global",
        duration: "24 hours",
        amount: priceNgn,
        provider: "fleexa",
        providerRequestId: bought.emailId,
        referenceCode: bought.address,
        status: "active",
        expiresAt,
        requestId,
        requestIntent: `email-otp:${product?.id ?? "generic"}`,
      }).returning();

      await tx.update(disposableInboxes).set({ status: "saved" })
        .where(and(eq(disposableInboxes.userId, user.id), eq(disposableInboxes.status, "active")));

      const [inboxRow] = await tx.insert(disposableInboxes).values({
        userId: user.id,
        provider: "fleexa",
        providerInboxId: bought.emailId,
        address: bought.address,
        domain: product?.domain ?? (bought.address.split("@")[1] ? `@${bought.address.split("@")[1]}` : null),
        tier: "paid",
        orderId: orderRow.id,
        status: "active",
        dailyKey: null,
        expiresAt,
      }).returning();

      const settle = await settleReservation({
        tx,
        userId: user.id,
        reservationId: reservation.reservationId,
        amount: priceNgn,
        description: `Email OTP purchase: ${productName}`,
        reference,
        orderId: orderRow.id,
      });

      return {
        order: orderRow,
        inbox: inboxRow,
        balance: settle.balance,
      };
    });

    return NextResponse.json({
      ok: true,
      balance,
      order: {
        id: order.id,
        reference: order.reference,
        productName: order.productName,
        amount: order.amount,
        status: order.status,
      },
      inbox: {
        id: inbox.id,
        address: inbox.address,
        domain: inbox.domain,
        tier: inbox.tier,
        status: inbox.status,
        expiresAt: inbox.expiresAt?.toISOString() ?? null,
        createdAt: inbox.createdAt.toISOString(),
      },
    });
  } catch (error) {
    return NextResponse.json({ error: "Failed to complete email purchase." }, { status: 500 });
  }
}
