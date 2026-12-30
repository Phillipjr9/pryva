// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

const location = vi.hoisted(() => ({ pathname: "/dashboard", query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.query),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => { cleanup(); location.pathname = "/dashboard"; location.query = ""; });
const shell = () => <DashboardShell buildId="test" user={{ name: "Ada", email: "ada@example.test", walletBalance: 0 }}>Content</DashboardShell>;

describe("dashboard navigation disclosure", () => {
  it("keeps all service links directly visible without collapsing behind a disclosure", () => {
    render(shell());
    const nav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    expect(within(nav).getByRole("link", { name: "Marketplace" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Social & Digital Accounts" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Social & Digital Accounts" }).getAttribute("href")).toBe("/dashboard/accounts");
    expect(within(nav).getByRole("link", { name: "Gift cards & vouchers" }).getAttribute("href")).toBe("/dashboard/services?category=gift-cards");
    expect(within(nav).queryByText("More services")).toBeNull();
  });

  it("highlights the active service and preserves the selected country", () => {
    location.pathname = "/dashboard/services";
    location.query = "country=us&category=gift-cards";
    render(shell());
    const nav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    const link = within(nav).getByRole("link", { name: "Gift cards & vouchers" });
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(link.getAttribute("href")).toBe("/dashboard/services?country=us&category=gift-cards");
  });
});
