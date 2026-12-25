import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blogPosts, getBlogPost } from "@/lib/content/blog";
import BlogPage from "@/app/(site)/blog/page";
import BlogArticlePage, { generateStaticParams } from "@/app/(site)/blog/[slug]/page";
import HelpPage from "@/app/(site)/help/page";
import StatusPage from "@/app/(site)/status/page";

// Sales switches live in the database; these tests cover configuration only.
vi.mock("@/lib/services/sales-controls", async (original) => ({
  ...(await original<typeof import("@/lib/services/sales-controls")>()),
  applySalesControls: async (entries: unknown) => entries,
}));

afterEach(() => vi.unstubAllEnvs());

describe("public content integrity", () => {
  it("provides a real guide for every blog card", async () => {
    const listing = renderToStaticMarkup(<BlogPage />);
    expect(generateStaticParams()).toHaveLength(blogPosts.length);
    expect(new Set(blogPosts.map((post) => post.slug)).size).toBe(blogPosts.length);
    for (const post of blogPosts) {
      expect(getBlogPost(post.slug)).toBe(post);
      expect(listing).toContain(`/blog/${post.slug}`);
      const html = renderToStaticMarkup(await BlogArticlePage({ params: Promise.resolve({ slug: post.slug }) }));
      expect(html).toContain(post.title);
      expect(html).toContain("All guides");
    }
  });
  it("uses working help links instead of placeholder anchors", () => {
    const html = renderToStaticMarkup(<HelpPage />);
    expect(html).not.toContain('href="#"');
    expect(html).toContain("/blog/esim-travel-guide");
  });
  it("does not invent uptime or incidents and reports derived availability", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://mock.invalid/db");
    vi.stubEnv("VERCEL_ENV", "production");
    for (const key of ["BITCALL_KEY_ID", "BITCALL_API_SECRET", "FLEEXA_API_KEY"]) vi.stubEnv(key, "");
    const html = renderToStaticMarkup(await StatusPage());
    expect(html).toContain("Live uptime, incidents and stock levels are not monitored here");
    // With no configured source there is no live ordering path. A mapping alone
    // must not be advertised as proof of deliverability.
    const row = html.split("Virtual numbers &amp; rentals</h3>")[1]?.split("<h3")[0];
    expect(row).toContain("Not available yet");
    expect(row).not.toContain("Open for orders");
    expect(html).not.toContain("can be ordered and delivered automatically");
    expect(html).not.toMatch(/99\.\d+%|all systems operational|resolved incident/i);
  });
  it("distinguishes account checkout configuration from stock and links to the catalogue", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://mock.invalid/db");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("BULKACC_API_KEY", "test-only");
    const html = renderToStaticMarkup(await StatusPage());
    const row = html.split("Digital accounts</h3>")[1]?.split("<h3")[0];
    expect(row).toContain("Open for orders");
    expect(row).not.toContain(">Available<");
    expect(row).toContain("availability are checked when browsing and at checkout");
    expect(row).toContain('href="/accounts"');
  });
  it("does not list retired gift cards even when wallet actions are configured", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://mock.invalid/db");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_test-only");
    const html = renderToStaticMarkup(await StatusPage());
    expect(html).toContain("Top-ups and withdrawals are open.");
    expect(html).not.toMatch(/gift cards?/i);
  });
  it("does not promise automatic refunds or unverified top-up credit", () => {
    const dashboard = readFileSync(fileURLToPath(new URL("../app/dashboard/page.tsx", import.meta.url)), "utf8");
    const topUp = readFileSync(fileURLToPath(new URL("../app/dashboard/wallet/TopUpReturn.tsx", import.meta.url)), "utf8");
    expect(dashboard).not.toContain("Nothing arrives? Nothing lost");
    expect(dashboard).toContain("Refund eligibility");
    expect(topUp).not.toMatch(/lands (?:in your wallet )?automatically/);
    expect(topUp).toContain("before paying again");
  });
});
