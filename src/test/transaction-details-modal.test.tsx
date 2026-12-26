// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
  TransactionDetailsModal,
  type TransactionDetails,
} from "@/components/dashboard/TransactionDetailsModal";
import { RecentTransactions } from "@/app/dashboard/wallet/RecentTransactions";

afterEach(cleanup);

describe("TransactionDetailsModal", () => {
  const sampleCreditTx: TransactionDetails = {
    id: "tx-deposit-101",
    userId: "usr-1",
    type: "deposit",
    amount: 15000,
    balanceAfter: 25000,
    description: "Top-up via Paystack (card)",
    reference: "TOP-PAY-001",
    createdAt: new Date("2026-12-25T14:30:00Z"),
  };

  const samplePurchaseTx: TransactionDetails = {
    id: "tx-purchase-202",
    userId: "usr-1",
    type: "purchase",
    amount: 3200,
    balanceAfter: 21800,
    description: "Purchase: WhatsApp SMS OTP",
    reference: "PRY-ORD-8899",
    createdAt: new Date("2026-12-25T15:00:00Z"),
    orderId: "ord-8899",
  };

  it("does not render when transaction is null", () => {
    const { container } = render(
      <TransactionDetailsModal transaction={null} onClose={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders full transaction metadata for a deposit", () => {
    const onClose = vi.fn();
    render(<TransactionDetailsModal transaction={sampleCreditTx} onClose={onClose} />);

    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText("Transaction details")).toBeDefined();
    expect(screen.getByText("Top-up via Payment provider (card)")).toBeDefined();
    expect(screen.getByText("TOP-PAY-001")).toBeDefined();
    expect(screen.getByText("Wallet Top-up")).toBeDefined();
    expect(screen.getByText("Settled")).toBeDefined();
    expect(screen.getByText("tx-deposit-101")).toBeDefined();

    // Balances
    expect(screen.getByText("Estimated before")).toBeDefined();
    expect(screen.getByText("Balance after")).toBeDefined();

    // Support link
    expect(screen.getByText("Need help with this transaction?")).toBeDefined();

    // Close button
    const closeBtn = screen.getByRole("button", { name: "Close transaction details" });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders order link when orderId is provided", () => {
    render(<TransactionDetailsModal transaction={samplePurchaseTx} onClose={vi.fn()} />);

    expect(screen.getByText("Service Purchase")).toBeDefined();
    const orderLink = screen.getByRole("link", { name: "View order details →" });
    expect(orderLink.getAttribute("href")).toBe("/dashboard/orders/ord-8899");
  });

  it("closes on Escape key press", () => {
    const onClose = vi.fn();
    render(<TransactionDetailsModal transaction={sampleCreditTx} onClose={onClose} />);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("RecentTransactions clickable rows", () => {
  it("opens modal when clicking a row with transaction details", () => {
    const rows = [
      {
        direction: "in" as const,
        searchText: "Top-up REF-123",
        transaction: {
          id: "tx-1",
          type: "deposit",
          amount: 5000,
          balanceAfter: 12000,
          description: "Top-up via Card",
          reference: "REF-123",
          createdAt: new Date("2026-12-25T12:00:00Z"),
        },
        content: <div>Top-up ₦5,000 REF-123</div>,
      },
    ];

    render(<RecentTransactions rows={rows} />);

    // Click the row button
    const rowBtn = screen.getByRole("button", { name: /Top-up ₦5,000 REF-123/i });
    fireEvent.click(rowBtn);

    // Modal opens
    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText("REF-123")).toBeDefined();
    expect(screen.getByText("Wallet Top-up")).toBeDefined();
  });
});
