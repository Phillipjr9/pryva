import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteFooter } from "@/components/site/SiteFooter";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { blogPosts } from "@/lib/content/blog";

const root = join(process.cwd(), "src");
const read = (relative: string) => readFileSync(join(root, relative), "utf8");

function footerHrefs(): string[] {
  return [...renderToStaticMarkup(<SiteFooter />).matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
}

describe("public site destinations", () => {
  it("links every published page from the footer", () => {
    const hrefs = new Set(footerHrefs());
    // /blog, /help, /testimonials and /status were published pages that nothing
    // on the site linked to; /terms and /privacy were missing from the footer
    // while the less central refund and cookie policies were listed.
    for (const href of ["/blog", "/help", "/testimonials", "/status", "/terms", "/privacy", "/refund-policy", "/account-provenance", "/cookie-policy", "/about", "/how-it-works", "/pricing", "/faq", "/contact", "/accounts"]) {
      expect(hrefs.has(href), href).toBe(true);
    }
  });

  it("keeps every footer link pointing at a real route", () => {
    for (const href of footerHrefs()) {
      // The social links are the only external hrefs, and they are deliberately
      // absolute. Everything else has to resolve to a page that exists.
      if (href.startsWith("https://")) continue;
      expect(href.startsWith("/"), `relative or absolute only: ${href}`).toBe(true);
      const path = href.split("?")[0].replace(/^\//, "");
      const exists = ["app", "app/(site)", "app/(auth)"].some((base) =>
        existsSync(join(root, base, path, "page.tsx")),
      );
      expect(exists, href).toBe(true);
    }
  });

  it("never links a footer destination off-site by accident", () => {
    const external = footerHrefs().filter((href) => href.startsWith("http"));
    // Every external link is an https URL, and there are only as many as there
    // are social platforms: a typo'd internal path must not come back as one.
    for (const href of external) expect(href.startsWith("https://")).toBe(true);
    expect(external.length).toBeLessThanOrEqual(4);
  });

  it("lists the help centre, feedback page and every blog post in the sitemap", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls.some(url => /\/(gift-cards|digital-services)$/.test(url))).toBe(false);
    // Host-agnostic on purpose: the origin is configuration, the paths are the
    // contract. A path contract must not depend on an environment-specific host.
    expect(urls.some((url) => url.endsWith("/help"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/testimonials"))).toBe(true);
    for (const post of blogPosts) expect(urls.some((url) => url.endsWith(`/blog/${post.slug}`))).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("keeps crawlers out of the authenticated areas", () => {
    const rules = robots().rules;
    const disallow = Array.isArray(rules) ? rules[0].disallow : rules.disallow;
    expect(disallow).toEqual(expect.arrayContaining(["/dashboard", "/admin", "/api"]));
  });

  it("renders one header on the catalog pages, not a second stale sign-in bar", () => {
    for (const page of ["virtual-numbers", "esim", "proxies", "email-otp", "pricing"]) {
      const source = read(`app/(site)/${page}/page.tsx`);
      expect(source, page).not.toContain("<header");
    }
  });

  it("uses the shared support form on the public contact page", () => {
    const source = read("app/(site)/contact/page.tsx");
    expect(source).toContain('import { ContactForm } from "@/components/site/ContactForm"');
    // The duplicated form saved machine topics ("general", "billing") while the
    // dashboard form saved labels ("Wallet or refund") into the same column.
    expect(source).not.toContain('"use client"');
    expect(source).not.toContain('value: "general"');
    expect(source).toContain("export const metadata");
  });

  it("offers a way onward instead of a dead end when listings are unavailable", () => {
    const browser = read("app/(site)/accounts/AccountsBrowser.tsx");
    expect(browser).not.toContain("preview");
    expect(browser).not.toContain("demo");
    expect(browser).toContain("Accounts are almost ready");
    expect(browser).toContain('href="/virtual-numbers"');
    expect(read("app/(site)/accounts/page.tsx")).not.toContain("isPreviewDatabase");
  });

  it("routes the help centre's wallet link through sign-in for signed-out visitors", () => {
    expect(read("app/(site)/help/page.tsx")).toContain("/login?next=%2Fdashboard%2Fwallet");
  });

  it("keeps the three footer columns readable on small screens by stacking them vertically", () => {
    const markup = renderToStaticMarkup(<SiteFooter />);
    expect(markup).toContain("grid-cols-1");
    expect(markup).toContain("sm:grid-cols-2");
    expect(markup).toContain("lg:grid-cols-3");
  });

  it("keeps the policy tables readable on mobile without forcing oversized widths", () => {
    const refund = read("app/(site)/refund-policy/page.tsx");
    const cookie = read("app/(site)/cookie-policy/page.tsx");
    expect(refund).not.toContain("min-w-[32rem]");
    expect(cookie).not.toContain("min-w-[34rem]");
    expect(refund).toContain("overflow-x-auto");
    expect(cookie).toContain("overflow-x-auto");
  });

  it("keeps the pricing cards readable on mobile by stacking them vertically", () => {
    const pricing = read("app/(site)/pricing/page.tsx");
    expect(pricing).toContain("grid-cols-1");
    expect(pricing).toContain("sm:grid-cols-2");
    expect(pricing).toContain("lg:grid-cols-3");
  });
});
