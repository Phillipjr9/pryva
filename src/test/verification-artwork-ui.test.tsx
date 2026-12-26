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

  it("shows a verified site's own favicon instead of a blank tile", () => {
    const { container } = render(<ServiceCard item={{ ...item, name: "7-Eleven", artwork: { kind: "site-favicon", domain: "7-eleven.com" } }} countryName="United States" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://www.google.com/s2/favicons?domain=7-eleven.com&sz=64");
    expect(screen.getByRole("heading", { name: "7-Eleven" })).toBeTruthy();
  });

  it("never leaves a listing without a tile, whatever artwork it has", () => {
    const cases: Array<{ artwork: ExplorerItem["artwork"]; name: string }> = [
      { artwork: { kind: "service", name: "numbers" }, name: "888casino" },
      { artwork: { kind: "unidentified-inbox" }, name: "Mystery inbox" },
      { artwork: { kind: "site-favicon", domain: "not a domain" }, name: "Broken domain" },
    ];
    for (const { artwork, name } of cases) {
      const { container, unmount } = render(<ServiceCard item={{ ...item, name, artwork }} countryName="United States" />);
      // A tile is always present: a glyph or monogram, never an empty space.
      expect(container.querySelector("article span")).toBeTruthy();
      expect(screen.getByRole("heading", { name })).toBeTruthy();
      unmount();
      cleanup();
    }
  });

  it("falls back to the listing's own initial when its mark cannot load", () => {
    const { container } = render(<ServiceCard item={{ ...item, name: "7-Eleven", artwork: { kind: "site-favicon", domain: "7-eleven.com" } }} countryName="United States" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("7");
    expect(screen.getByRole("heading", { name: "7-Eleven" })).toBeTruthy();
  });
});
