// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { OperatorNav } from "@/app/admin/(console)/OperatorNav";

const mockLocation = vi.hoisted(() => ({ pathname: "/dashboard", query: "" }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockLocation.pathname,
  useSearchParams: () => new URLSearchParams(mockLocation.query),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  mockLocation.pathname = "/dashboard";
  mockLocation.query = "";
});

describe("Dashboard Accordion Navigation", () => {
  it("renders collapsible accordion headers for Manage, Buy, and You", () => {
    mockLocation.pathname = "/dashboard";
    render(
      <DashboardShell
        buildId="test"
        user={{ name: "Alex", email: "alex@example.com", walletBalance: 10000 }}
      >
        <p>Main content</p>
      </DashboardShell>,
    );

    const nav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    const manageBtn = within(nav).getByRole("button", { name: /Manage/i });
    const buyBtn = within(nav).getByRole("button", { name: /Buy/i });
    const youBtn = within(nav).getByRole("button", { name: /You/i });

    expect(manageBtn.getAttribute("aria-expanded")).toBe("true");
    expect(buyBtn.getAttribute("aria-expanded")).toBe("true");
    expect(youBtn.getAttribute("aria-expanded")).toBe("true");

    // Click Manage to collapse
    fireEvent.click(manageBtn);
    expect(manageBtn.getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).queryByRole("link", { name: "Wallet" })).toBeNull();

    // Click Manage again to expand
    fireEvent.click(manageBtn);
    expect(manageBtn.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Wallet" })).toBeTruthy();
  });

  it("auto-expands the group containing the active route", () => {
    mockLocation.pathname = "/dashboard/settings";
    render(
      <DashboardShell
        buildId="test"
        user={{ name: "Alex", email: "alex@example.com", walletBalance: 10000 }}
      >
        <p>Settings</p>
      </DashboardShell>,
    );

    const nav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    const youBtn = within(nav).getByRole("button", { name: /You/i });
    expect(youBtn.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Settings" })).toBeTruthy();
  });
});

describe("Admin Console Accordion Navigation", () => {
  it("renders accordion section headers and allows collapsing/expanding", () => {
    mockLocation.pathname = "/admin";
    render(
      <OperatorNav
        email="ops@example.com"
        name="Operator"
        mobileOpen={false}
        onNavigate={vi.fn()}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "Operator sections" });
    const commerceBtn = within(nav).getByRole("button", { name: /Commerce/i });
    const financeBtn = within(nav).getByRole("button", { name: /Finance/i });

    expect(commerceBtn.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Orders" })).toBeTruthy();

    // Collapse Commerce section
    fireEvent.click(commerceBtn);
    expect(commerceBtn.getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).queryByRole("link", { name: "Orders" })).toBeNull();

    // Re-expand Commerce section
    fireEvent.click(commerceBtn);
    expect(commerceBtn.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Orders" })).toBeTruthy();
  });

  it("auto-expands the section containing the active route", () => {
    mockLocation.pathname = "/admin/support";
    render(
      <OperatorNav
        email="ops@example.com"
        name="Operator"
        mobileOpen={false}
        onNavigate={vi.fn()}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "Operator sections" });
    const customersBtn = within(nav).getByRole("button", { name: /Customers/i });
    expect(customersBtn.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Support" })).toBeTruthy();
  });
});
