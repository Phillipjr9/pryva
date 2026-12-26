import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileUserInFlightWithdrawals } from "@/lib/payments/payouts";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  verifyTransfer: vi.fn(),
  settleTransferEvent: vi.fn(),
  refundWithdrawal: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mocks.select,
  },
}));

vi.mock("@/lib/payments/paystack", () => ({
  verifyTransfer: mocks.verifyTransfer,
  initiateTransfer: vi.fn(),
  isPaystackConfigured: () => true,
}));

vi.mock("@/lib/payments/paystack-transfer-settlement", () => ({
  settleTransferEvent: mocks.settleTransferEvent,
}));

vi.mock("@/lib/payments/withdrawal-refund", () => ({
  refundWithdrawal: mocks.refundWithdrawal,
}));

vi.mock("@/lib/platform/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe("reconcileUserInFlightWithdrawals", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "postgres://test/db");
    mocks.select.mockReset();
    mocks.verifyTransfer.mockReset();
    mocks.settleTransferEvent.mockReset();
    mocks.refundWithdrawal.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("settles in-flight processing withdrawals that succeeded on Paystack", async () => {
    const row = {
      id: "wd-1",
      userId: "user-123",
      status: "processing",
      amount: 5000,
      paystackReference: "ref-123",
      transferReference: "TRF-abc",
      createdAt: new Date(),
    };

    mocks.select.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [row],
        }),
      }),
    });

    mocks.verifyTransfer.mockResolvedValue({
      status: true,
      data: {
        status: "success",
        amount: 500000,
        currency: "NGN",
        transfer_code: "TRF-abc",
      },
    });

    mocks.settleTransferEvent.mockResolvedValue("settled");

    const result = await reconcileUserInFlightWithdrawals("user-123");
    expect(result.settled).toBe(true);
    expect(result.remainingInFlight).toBe(0);
    expect(mocks.verifyTransfer).toHaveBeenCalledWith("ref-123");
    expect(mocks.settleTransferEvent).toHaveBeenCalledWith(expect.objectContaining({
      event: "transfer.success",
      reference: "ref-123",
      amountKobo: 500000,
      providerStatus: "success",
    }));
  });

  it("refunds in-flight processing withdrawals that failed or were reversed on Paystack", async () => {
    const row = {
      id: "wd-2",
      userId: "user-123",
      status: "processing",
      amount: 10000,
      paystackReference: "ref-failed",
      transferReference: "TRF-xyz",
      createdAt: new Date(),
    };

    mocks.select.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [row],
        }),
      }),
    });

    mocks.verifyTransfer.mockResolvedValue({
      status: true,
      data: {
        status: "failed",
        amount: 1000000,
        currency: "NGN",
        transfer_code: "TRF-xyz",
        reason: "Account does not exist",
      },
    });

    mocks.settleTransferEvent.mockResolvedValue("refunded");

    const result = await reconcileUserInFlightWithdrawals("user-123");
    expect(result.settled).toBe(true);
    expect(result.remainingInFlight).toBe(0);
    expect(mocks.settleTransferEvent).toHaveBeenCalledWith(expect.objectContaining({
      event: "transfer.failed",
      reference: "ref-failed",
      amountKobo: 1000000,
      providerStatus: "failed",
      reason: "Account does not exist",
    }));
  });

  it("refunds uninitiated pending withdrawals older than 5 minutes", async () => {
    const oldDate = new Date(Date.now() - 10 * 60_000);
    const row = {
      id: "wd-stale",
      userId: "user-123",
      status: "pending",
      amount: 2000,
      paystackReference: null,
      transferReference: null,
      createdAt: oldDate,
    };

    mocks.select.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [row],
        }),
      }),
    });

    mocks.refundWithdrawal.mockResolvedValue({ id: "wd-stale" });

    const result = await reconcileUserInFlightWithdrawals("user-123");
    expect(result.settled).toBe(true);
    expect(result.remainingInFlight).toBe(0);
    expect(mocks.refundWithdrawal).toHaveBeenCalledWith({
      withdrawalId: "wd-stale",
      from: ["pending"],
      to: "failed",
      note: "Request was uninitiated and has been refunded.",
    });
  });

  it("keeps genuine still-pending provider transfers in flight", async () => {
    const row = {
      id: "wd-still-pending",
      userId: "user-123",
      status: "processing",
      amount: 3000,
      paystackReference: "ref-pending",
      transferReference: "TRF-pend",
      createdAt: new Date(),
    };

    mocks.select.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [row],
        }),
      }),
    });

    mocks.verifyTransfer.mockResolvedValue({
      status: true,
      data: {
        status: "pending",
        amount: 300000,
        currency: "NGN",
        transfer_code: "TRF-pend",
      },
    });

    const result = await reconcileUserInFlightWithdrawals("user-123");
    expect(result.settled).toBe(false);
    expect(result.remainingInFlight).toBe(1);
    expect(mocks.settleTransferEvent).not.toHaveBeenCalled();
  });
});
