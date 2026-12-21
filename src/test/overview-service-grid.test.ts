import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(process.cwd(), "src");
const overview = readFileSync(join(root, "app/dashboard/page.tsx"), "utf8");

/**
 * The "Select a service" hub at desktop width.
 *
 * Captured at 1440px: the tiles read "Nu…", "Single+…", "Soc…" — the shortcuts
 * were unusable on the largest screens and perfectly legible on a phone, which
 * is the opposite of what a responsive grid is supposed to do. The tiles go
 * two-up at `sm` because that is when each one has room to be a full row, but
 * from `lg` the panel is the *narrow* right-hand column of the overview grid
 * (0.75fr of ~1100px ≈ 330px), so two-up puts each tile at ~160px and the
 * labels truncate.
 */
describe("overview service hub", () => {
  const grid = overview.match(/className="mt-3 grid[^"]*"/)?.[0] ?? "";

  it("places digital families alongside other quick actions", () => {
    for (const category of ["games", "topups", "gift-cards", "subscriptions", "prepaid"]) expect(overview).toContain(`category=${category}`);
    expect(overview).not.toContain("<DigitalCatalogHighlights");
  });

  it("pins Social & Digital Accounts as a direct, clearly distinguished shortcut", () => {
    expect(overview).toContain('quickBuys.find((item) => item.category === "accounts")');
    expect(overview).toContain('quickBuys.filter((item) => item.category !== "accounts" && !hidden.includes');
    expect(overview).toContain('href={accountShortcut.href}');
    expect(overview).toContain("separate from the free inbox");
  });

  it("shows a short set of quick actions and keeps the rest under a disclosure", () => {
    expect(overview).toContain("serviceTiles.slice(0, 4).map(renderServiceTile)");
    expect(overview).toContain("serviceTiles.slice(4).map(renderServiceTile)");
    expect(overview).toContain(">More services</summary>");
    expect(overview).not.toContain("Recommended next");
  });

  it("keeps the shortcut status below the description instead of squeezing its label", () => {
    const shortcut = overview.slice(overview.indexOf('href={accountShortcut.href}'), overview.indexOf('<div className="mt-3 grid'));
    expect(shortcut.indexOf("separate from the free inbox")).toBeLessThan(shortcut.indexOf("{SERVICE_STATE_LABEL[accountState]}"));
    expect(shortcut).not.toContain("<ArrowRight");
    expect(shortcut).not.toContain("hidden min-[390px]:inline");
    expect(shortcut).toContain("mt-1.5 inline-flex");
  });

  it("keeps quick actions balanced on a phone and stacks to one column on the wide sidebar", () => {
    expect(grid).toContain("grid-cols-2");
    expect(grid).toContain("sm:grid-cols-2");
    expect(grid).toContain("lg:grid-cols-1");
  });

  it("applies the single-column rule after the phone-friendly two-up layout", () => {
    expect(grid.indexOf("sm:grid-cols-2")).toBeLessThan(grid.indexOf("lg:grid-cols-1"));
  });

  it("is the section that sits in the narrow column", () => {
    expect(overview).toContain("lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]");
    const section = overview.slice(overview.indexOf('aria-labelledby="select-service-title"'));
    expect(section.slice(0, 200)).toContain("lg:order-2");
  });

  it("wraps descriptive labels instead of truncating service names", () => {
    expect(overview).toContain('label: "Social & Digital Accounts"');
    const label = overview.match(/<span className="([^"]*)">\{item\.label\}<\/span>/)?.[1] ?? "";
    expect(label).not.toContain("truncate");
    expect(label).toContain("leading-tight");
  });
});
