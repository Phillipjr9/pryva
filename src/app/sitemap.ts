import { storefrontHidden } from "@/lib/services/storefront";
import type { MetadataRoute } from "next";
import { blogPosts } from "@/lib/content/blog";
import { canonicalSiteUrl } from "@/lib/platform/net";

const routes = [
  "",
  "/virtual-numbers",
  "/esim",
  "/proxies",
  "/email-otp",
  "/accounts",
  "/gift-cards",
  "/digital-services",
  "/blog",
  "/help",
  "/testimonials",
  "/reviews",
  "/referrals",
  "/status",
  "/terms",
  "/privacy",
  "/refund-policy",
  "/account-provenance",
  "/cookie-policy",
  "/pricing",
  "/how-it-works",
  "/about",
  "/faq",
  "/contact",
  "/login",
  "/signup",
];

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const hidden = await storefrontHidden();
  const base = canonicalSiteUrl();
  const services = new Map([["/virtual-numbers", "numbers"], ["/esim", "esim"], ["/accounts", "accounts"], ["/proxies", "proxies"], ["/email-otp", "email"]]);
  const staticRoutes = routes.filter(route => !hidden.includes(services.get(route) ?? "") && !(route === "/gift-cards" && hidden.includes("gift-cards")) && !(route === "/digital-services" && hidden.includes("subscriptions"))).map((route) => ({
    url: `${base}${route}`,
    lastModified: new Date(),
    changeFrequency: (route === "" ? "weekly" : "monthly") as "weekly" | "monthly",
    priority: route === "" ? 1 : route.startsWith("/pricing") ? 0.9 : 0.7,
  }));
  const posts = blogPosts.map((post) => ({
    url: `${base}/blog/${post.slug}`,
    lastModified: new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));
  return [...staticRoutes, ...posts];
}
