import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  reconcileTopUpPayment: vi.fn(),
  processAutoRefunds: vi.fn(),
  issueEmailVerification: vi.fn(),
  rateLimitEmailVerification: vi.fn(),
  dbSelect: vi.fn(),
  requireAuthApi: vi.fn(),
}));

vi.mock("@/lib/identity/auth", () => ({
  requireAuthApi: mocks.requireAuthApi,
}));

vi.mock("@/lib/platform/net", () => ({
  isSameOriginMutation: () => true,
}));

vi.mock("@/lib/platform/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/payments/topup-reconciliation", () => ({
  reconcileTopUpPayment: mocks.reconcileTopUpPayment,
}));

vi.mock("@/lib/services/auto-refund", () => ({
  processAutoRefunds: mocks.processAutoRefunds,
}));

vi.mock("@/lib/identity/email-verification", () => ({
  issueEmailVerification: mocks.issueEmailVerification,
  rateLimitEmailVerification: mocks.rateLimitEmailVerification,
}));

vi.mock("@/db", () => {
  const queryBuilder = {
    from: () => queryBuilder,
    where: () => queryBuilder,
    orderBy: () => queryBuilder,
    limit: (n: number) => Promise.resolve(mocks.dbSelect()),
    then: (resolve: (val: unknown) => unknown) => Promise.resolve(mocks.dbSelect()).then(resolve),
  };
  return {
    db: {
      select: () => queryBuilder,
    },
  };
});

import { POST } from "@/app/api/support/self-service/route";

const makeRequest = (body: Record<string, unknown>) =>
  new NextRequest("https://example.test/api/support/self-service", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAuthApi.mockResolvedValue({
    id: "user-123",
    email: "user@example.com",
    name: "User Example",
    walletBalance: 2500,
  });
  mocks.rateLimitEmailVerification.mockResolvedValue({ allowed: true });
  mocks.reconcileTopUpPayment.mockResolvedValue({
    outcome: "credited",
    amount: 5000,
    duplicate: false,
  });
  mocks.processAutoRefunds.mockResolvedValue({
    eligible: 1,
    refunded: 1,
    failed: 0,
  });
});

describe("POST /api/support/self-service", () => {
  it("rejects unauthorized calls", async () => {
    mocks.requireAuthApi.mockResolvedValue(null);
    const res = await POST(makeRequest({ action: "process_refunds" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain("Please sign in");
  });

  it("rejects unsupported actions", async () => {
    const res = await POST(makeRequest({ action: "unknown_action" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Unknown action");
  });

  describe("reconcile_deposits", () => {
    it("handles when user has no recent deposit attempts", async () => {
      mocks.dbSelect.mockResolvedValueOnce([]);
      const res = await POST(makeRequest({ action: "reconcile_deposits" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.creditedCount).toBe(0);
      expect(body.message).toContain("No recent wallet deposits found");
    });

    it("reconciles pending deposits and credits wallet", async () => {
      mocks.dbSelect
        .mockResolvedValueOnce([
          { id: "topup-1", reference: "PRY-TOPUP-123", amount: 5000, status: "pending" },
        ])
        .mockResolvedValueOnce([{ walletBalance: 7500 }]);

      const res = await POST(makeRequest({ action: "reconcile_deposits" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.creditedCount).toBe(1);
      expect(body.totalCredited).toBe(5000);
      expect(body.message).toContain("Successfully verified and credited 1 deposit");
      expect(mocks.reconcileTopUpPayment).toHaveBeenCalledWith({
        reference: "PRY-TOPUP-123",
        userId: "user-123",
        userEmail: "user@example.com",
      });
    });

    it("reports when all deposits were already credited", async () => {
      mocks.reconcileTopUpPayment.mockResolvedValue({
        outcome: "already_credited",
        amount: 5000,
        duplicate: true,
      });
      mocks.dbSelect
        .mockResolvedValueOnce([
          { id: "topup-1", reference: "PRY-TOPUP-123", amount: 5000, status: "success" },
        ])
        .mockResolvedValueOnce([{ walletBalance: 2500 }]);

      const res = await POST(makeRequest({ action: "reconcile_deposits" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.creditedCount).toBe(0);
      expect(body.message).toContain("already credited");
    });
  });

  describe("process_refunds", () => {
    it("sweeps undelivered numbers and refunds user wallet", async () => {
      mocks.dbSelect.mockResolvedValueOnce([{ walletBalance: 4000 }]);
      const res = await POST(makeRequest({ action: "process_refunds" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.refundedCount).toBe(1);
      expect(body.message).toContain("Processed 1 eligible refund");
      expect(mocks.processAutoRefunds).toHaveBeenCalledWith(20);
    });

    it("reports when no numbers needed a refund", async () => {
      mocks.processAutoRefunds.mockResolvedValue({
        eligible: 0,
        refunded: 0,
        failed: 0,
      });
      mocks.dbSelect.mockResolvedValueOnce([{ walletBalance: 2500 }]);

      const res = await POST(makeRequest({ action: "process_refunds" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.refundedCount).toBe(0);
      expect(body.message).toContain("No overdue undelivered numbers are pending refund right now");
    });
  });

  describe("resend_verification", () => {
    it("notifies when user is already verified", async () => {
      mocks.dbSelect.mockResolvedValueOnce([{ emailVerifiedAt: new Date() }]);
      const res = await POST(makeRequest({ action: "resend_verification" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.verified).toBe(true);
      expect(body.message).toContain("already verified");
      expect(mocks.issueEmailVerification).not.toHaveBeenCalled();
    });

    it("sends verification when user is unverified", async () => {
      mocks.dbSelect.mockResolvedValueOnce([{ emailVerifiedAt: null }]);
      const res = await POST(makeRequest({ action: "resend_verification" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.verified).toBe(false);
      expect(body.message).toContain("fresh verification link has been sent");
      expect(mocks.issueEmailVerification).toHaveBeenCalledWith("user-123", "user@example.com", "User Example");
    });

    it("rate limits verification email requests", async () => {
      mocks.dbSelect.mockResolvedValueOnce([{ emailVerifiedAt: null }]);
      mocks.rateLimitEmailVerification.mockResolvedValue({ allowed: false });

      const res = await POST(makeRequest({ action: "resend_verification" }));
      expect(res.status).toBe(429);
      const body = await res.json();
      expect(body.error).toContain("recently");
      expect(mocks.issueEmailVerification).not.toHaveBeenCalled();
    });
  });

  describe("get_active_orders", () => {
    it("returns formatted orders with OTP codes if delivered", async () => {
      mocks.dbSelect.mockResolvedValueOnce([
        {
          id: "order-1",
          reference: "ORD-001",
          productName: "USA WhatsApp Number",
          planLabel: "Single SMS",
          amount: 1500,
          status: "delivered",
          otpCode: "492019",
          createdAt: new Date("2026-12-25T10:00:00Z"),
          expiresAt: null,
        },
      ]);

      const res = await POST(makeRequest({ action: "get_active_orders" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.orders).toHaveLength(1);
      expect(body.orders[0].otpCode).toBe("492019");
      expect(body.orders[0].status).toBe("delivered");
      expect(body.orders[0].productName).toBe("USA WhatsApp Number");
    });
  });
});
