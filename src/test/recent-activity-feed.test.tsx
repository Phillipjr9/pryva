// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RecentActivityFeed, formatOrderTitle, type DashboardOrder, type DashboardTransaction } from "@/components/dashboard/RecentActivityFeed";

afterEach(cleanup);

const mockOrders: DashboardOrder[] = [
  {
    id: "ord-1",
    productName: "WhatsApp OTP",
    planLabel: "One-time SMS",
    reference: "ORD-WA-001",
    amount: 1500,
    status: "delivered",
    createdAt: new Date("2026-12-25T10:00:00Z"),
    service: "verification",
    refundedAt: null,
  },
  {
    id: "ord-2",
    productName: "Telegram Account",
    planLabel: "Aged 2023",
    reference: "ORD-TG-002",
    amount: 8500,
    status: "delivered",
    createdAt: new Date("2026-12-24T12:00:00Z"),
    service: "accounts",
    refundedAt: null,
  },
  {
    id: "ord-3",
    productName: "US Virtual Number",
    planLabel: "30-day rental",
    reference: "ORD-US-003",
    amount: 12000,
    status: "review",
    createdAt: new Date("2026-12-23T15:00:00Z"),
    service: "numbers",
    refundedAt: null,
  },
];

const mockTransactions: DashboardTransaction[] = [
  {
    id: "tx-1",
    userId: "usr-1",
    type: "deposit",
    amount: 20000,
    balanceAfter: 20000,
    description: "Top-up via Paystack (card)",
    reference: "TOP-001",
    createdAt: new Date("2026-12-25T09:30:00Z"),
  },
  {
    id: "tx-2",
    userId: "usr-1",
    type: "purchase",
    amount: 1500,
    balanceAfter: 18500,
    description: "Purchase: WhatsApp OTP",
    reference: "ORD-WA-001",
    createdAt: new Date("2026-12-25T10:00:00Z"),
  },
  {
    id: "tx-3",
    userId: "usr-1",
    type: "withdrawal",
    amount: 5000,
    balanceAfter: 13500,
    description: "Withdrawal to Access Bank (0123456789)",
    reference: "WD-001",
    createdAt: new Date("2026-12-22T08:00:00Z"),
  },
];

describe("RecentActivityFeed", () => {
  it("renders the merged activity feed with both orders and transactions", () => {
    render(<RecentActivityFeed orders={mockOrders} transactions={mockTransactions} />);

    expect(screen.getByRole("heading", { name: "Recent activity" })).toBeDefined();
    expect(screen.getByText("All orders →")).toBeDefined();
    expect(screen.getByText("Statement →")).toBeDefined();

    // In All tab, order items and non-redundant topup/withdrawal items are displayed
    expect(screen.getByText("WhatsApp OTP · One-time SMS")).toBeDefined();
    expect(screen.getByText("Telegram Account · Aged 2023")).toBeDefined();
    expect(screen.getByText(/View delivery details/)).toBeDefined();
    expect(screen.getByText("Top-up via Payment provider (card)")).toBeDefined();
  });

  it("filters to orders when the Orders tab is clicked", () => {
    render(<RecentActivityFeed orders={mockOrders} transactions={mockTransactions} />);

    const ordersTab = screen.getByRole("tab", { name: /^orders/i });
    fireEvent.click(ordersTab);

    expect(ordersTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("WhatsApp OTP · One-time SMS")).toBeDefined();
    expect(screen.getByText("Telegram Account · Aged 2023")).toBeDefined();
    expect(screen.getByText("US Virtual Number · 30-day rental")).toBeDefined();

    // Top-up should not be in the orders tab
    expect(screen.queryByText("Top-up via Payment provider (card)")).toBeNull();
  });

  it("filters to wallet transactions when the Wallet tab is clicked", () => {
    render(<RecentActivityFeed orders={mockOrders} transactions={mockTransactions} />);

    const walletTab = screen.getByRole("tab", { name: /^wallet/i });
    fireEvent.click(walletTab);

    expect(walletTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Top-up via Payment provider (card)")).toBeDefined();
    expect(screen.getByText("Withdrawal to Access Bank (0123456789)")).toBeDefined();
  });

  it("renders friendly empty states when there are no items", () => {
    render(<RecentActivityFeed orders={[]} transactions={[]} />);

    expect(screen.getByText("No activity recorded yet.")).toBeDefined();
    expect(screen.getByText("Explore services in the marketplace →")).toBeDefined();
  });

  it("opens transaction details modal when a wallet transaction is clicked", () => {
    render(<RecentActivityFeed orders={mockOrders} transactions={mockTransactions} />);

    // Click on the top-up transaction item
    const topupBtn = screen.getByText("Top-up via Payment provider (card)");
    fireEvent.click(topupBtn);

    // Modal dialog is shown
    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText("Transaction details")).toBeDefined();
    expect(screen.getByText("TOP-001")).toBeDefined();
    expect(screen.getByText("Copy ref")).toBeDefined();

    // Close button dismisses modal
    const closeBtn = screen.getByRole("button", { name: "Close transaction details" });
    fireEvent.click(closeBtn);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("deduplicates redundant tokens in order titles", () => {
    expect(formatOrderTitle("Telegram", "US number · Telegram")).toBe("Telegram · US number");
    expect(formatOrderTitle("Telegram · US number", "Telegram")).toBe("Telegram · US number");
    expect(formatOrderTitle("Instagram - US number", "Instagram")).toBe("Instagram - US number");
    expect(formatOrderTitle("United States", "US number")).toBe("United States · US number");
    expect(formatOrderTitle("Global 300 MB - 3 days", "300MB of data - 3 days")).toBe("Global 300 MB - 3 days");
  });
});
