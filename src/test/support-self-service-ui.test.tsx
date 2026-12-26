// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { SupportSelfServiceHub } from "@/components/support/SupportSelfServiceHub";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
}));

beforeEach(() => {
  refresh.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

describe("SupportSelfServiceHub", () => {
  it("renders all 4 self-service interactive cards", () => {
    render(<SupportSelfServiceHub />);
    expect(screen.getByText("Check Missing Deposit")).toBeDefined();
    expect(screen.getByText("Claim Number Refund")).toBeDefined();
    expect(screen.getByText("Check Live Codes")).toBeDefined();
    expect(screen.getByText("Resend Email Link")).toBeDefined();
  });

  it("triggers missing deposit check and renders feedback message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          creditedCount: 1,
          message: "Successfully verified and credited 1 deposit totaling ₦5,000 to your wallet!",
        })
      )
    );

    render(<SupportSelfServiceHub />);
    const button = screen.getByRole("button", { name: /Verify & Credit Wallet/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText(/Successfully verified and credited 1 deposit/i)).toBeDefined();
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("triggers auto-refund sweep and renders feedback message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          refundedCount: 1,
          message: "Processed 1 eligible refund for undelivered numbers! Funds have been returned to your wallet.",
        })
      )
    );

    render(<SupportSelfServiceHub />);
    const button = screen.getByRole("button", { name: /Scan & Claim Refund/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText(/Processed 1 eligible refund/i)).toBeDefined();
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("triggers verification email resend", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          verified: false,
          message: "A fresh verification link has been sent to user@example.com.",
        })
      )
    );

    render(<SupportSelfServiceHub />);
    const button = screen.getByRole("button", { name: /Send Fresh Link/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText(/A fresh verification link has been sent/i)).toBeDefined();
    });
  });

  it("fetches and displays live orders and OTP codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          orders: [
            {
              id: "ord-1",
              reference: "ORD-999",
              productName: "US WhatsApp Number",
              planLabel: "Single SMS",
              amount: 1200,
              status: "delivered",
              otpCode: "827104",
              createdAt: "2026-12-25T12:00:00.000Z",
              expiresAt: null,
            },
          ],
        })
      )
    );

    render(<SupportSelfServiceHub />);
    const button = screen.getByRole("button", { name: /View Recent Codes/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText(/US WhatsApp Number/i)).toBeDefined();
      expect(screen.getByText("827104")).toBeDefined();
    });
  });
});
