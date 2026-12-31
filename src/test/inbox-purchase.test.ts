import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  user: { id: "u-inbox-1", email: "user@example.com" } as { id: string; email: string } | null,
  sameOrigin: true,
  configured: true,
  rateLimitAllowed: true,
  products: [
    { id: "fleexa-p1", name: "Gmail OTP", domain: "gmail.com", priceNgn: 250, stock: 50 },
    { id: "fleexa-p2", name: "Generic OTP", domain: "outlook.com", priceNgn: 300, stock: 10 },
  ],
  buyResult: {
    emailId: "bought-fleexa-id",
    address: "temp123@gmail.com",
    expiresAt: "2026-12-31T23:59:59Z",
  },
  reserveKind: "reserved" as "reserved" | "insufficient" | "ineligible" | "conflict",
  balance: 10_000,
  released: false,
  settled: false,
}));

vi.mock("@/lib/identity/auth", () => ({
  requireAuthApi: async () => state.user,
}));

vi.mock("@/lib/platform/net", () => ({
  isSameOriginMutation: () => state.sameOrigin,
}));

vi.mock("@/lib/platform/financial-environment", () => ({
  financialActionsUnavailable: () => false,
}));

vi.mock("@/lib/platform/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/platform/rate-limit")>();
  return {
    ...actual,
    apiRateLimiter: async () => ({ allowed: state.rateLimitAllowed, unavailable: false }),
  };
});

vi.mock("@/lib/providers/fleexa", () => ({
  isFleexaConfigured: () => state.configured,
  listFleexaEmailProducts: async () => state.products,
  buyFleexaEmail: async () => state.buyResult,
}));

vi.mock("@/lib/payments/reservations", () => ({
  reserveWallet: async () => {
    if (state.reserveKind === "reserved") {
      return { kind: "reserved", reservationId: "res-123", balance: state.balance };
    }
    return { kind: state.reserveKind, balance: state.balance };
  },
  settleReservation: async () => {
    state.settled = true;
    return { balance: state.balance - 500, reservationAlreadyClosed: false };
  },
  releaseReservation: async () => {
    state.released = true;
  },
}));

vi.mock("@/db", () => {
  const fakeTx = {
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(async () => [
          {
            id: "order-123",
            reference: "EML-123456",
            productName: "Gmail OTP",
            amount: 500,
            status: "active",
            address: "temp123@gmail.com",
            createdAt: new Date(),
          },
        ]),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => []),
      })),
    })),
  };
  return {
    db: {
      transaction: async (cb: (tx: any) => Promise<any>) => cb(fakeTx),
    },
  };
});

import { GET as getProducts } from "@/app/api/inbox/products/route";
import { POST as purchaseEmail } from "@/app/api/inbox/purchase/route";

beforeEach(() => {
  state.user = { id: "u-inbox-1", email: "user@example.com" };
  state.sameOrigin = true;
  state.configured = true;
  state.rateLimitAllowed = true;
  state.reserveKind = "reserved";
  state.released = false;
  state.settled = false;
});

describe("GET /api/inbox/products", () => {
  it("returns email products with retail markup", async () => {
    const res = await getProducts();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.configured).toBe(true);
    expect(data.products).toHaveLength(2);
    expect(data.products[0]).toMatchObject({
      id: "fleexa-p1",
      name: "Gmail OTP",
      domain: "gmail.com",
      costNgn: 250,
    });
    expect(data.products[0].priceNgn).toBeGreaterThan(250);
  });

  it("handles unconfigured fleexa gracefully", async () => {
    state.configured = false;
    const res = await getProducts();
    const data = await res.json();

    expect(data.ok).toBe(true);
    expect(data.configured).toBe(false);
    expect(data.products).toEqual([]);
  });
});

describe("POST /api/inbox/purchase", () => {
  function makeReq(body: Record<string, any>) {
    return new NextRequest(new URL("https://pryva.test/api/inbox/purchase"), {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://pryva.test" },
      body: JSON.stringify(body),
    });
  }

  it("rejects unauthorized users", async () => {
    state.user = null;
    const res = await purchaseEmail(makeReq({}));
    expect(res.status).toBe(401);
  });

  it("rejects cross-origin mutations", async () => {
    state.sameOrigin = false;
    const res = await purchaseEmail(makeReq({}));
    expect(res.status).toBe(403);
  });

  it("rejects when wallet balance is insufficient", async () => {
    state.reserveKind = "insufficient";
    const res = await purchaseEmail(makeReq({ productId: "fleexa-p1" }));
    expect(res.status).toBe(402);
  });

  it("successfully reserves, purchases upstream, inserts order & inbox, and settles", async () => {
    const res = await purchaseEmail(makeReq({ productId: "fleexa-p1" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.order).toBeDefined();
    expect(data.inbox).toBeDefined();
    expect(state.settled).toBe(true);
  });
});
