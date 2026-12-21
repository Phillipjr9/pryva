// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ServiceCard } from "@/components/dashboard/ServiceExplorer";
import type { ExplorerItem } from "@/lib/services/service-explorer";

afterEach(cleanup);

const item: ExplorerItem = {
  id: "test", category: "verification", name: "Activision", description: "Live offer", tag: "Other",
  artwork: { kind: "simple-icon", slug: "activision", hex: "000000", version: "16.36.0" },
  source: "live", coverage: "catalog-country", stock: 3, myUnits: null, price: 1000, action: null,
};

describe("verified listing artwork", () => {
  it("renders the correct locally served mark and no third-party image request", () => {
    const { container } = render(<ServiceCard item={item} countryName="United States" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/brand-icons/activision");
    expect(container.innerHTML).not.toContain("google.com/s2/favicons");
    expect(container.innerHTML).not.toContain("cdn.jsdelivr.net");
    expect(screen.getByRole("heading", { name: "Activision" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Purchasing locked" })).toBeTruthy();
  });

  it("uses the reviewed local logo for a social platform", () => {
    const socialItem: ExplorerItem = { ...item, category: "social", name: "Shopee Followers", artwork: { kind: "verified-brand-logo", slug: "social-shopee" } };
    const { container } = render(<ServiceCard item={socialItem} countryName="Nigeria" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/verification-logos/social-shopee.svg");
    expect(screen.getByRole("heading", { name: "Shopee Followers" })).toBeTruthy();
  });

  it("keeps a usable listing if its logo cannot be loaded", () => {
    const { container } = render(<ServiceCard item={item} countryName="United States" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("heading", { name: "Activision" })).toBeTruthy();
  });

  it("keeps a reviewable card when the artwork changes between renders", () => {
    const { container, rerender } = render(<ServiceCard item={{ ...item, artwork: { kind: "verified-brand-logo", slug: "adobe" } }} countryName="United States" />);
    rerender(<ServiceCard item={{ ...item, artwork: { kind: "site-favicon", domain: "25clicks.com" } }} countryName="United States" />);
    rerender(<ServiceCard item={{ ...item, artwork: { kind: "unidentified-inbox" } }} countryName="United States" />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("heading", { name: "Activision" })).toBeTruthy();
  });
});
