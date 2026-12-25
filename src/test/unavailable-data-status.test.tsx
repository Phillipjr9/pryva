vi.mock("@/lib/services/storefront", () => ({ storefrontHidden: async () => [] }));
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import StatusPage from "@/app/(site)/status/page";
const auth = vi.hoisted(() => ({ current: vi.fn() }));
vi.mock("@/lib/identity/auth", () => ({ requireAuthApi: auth.current }));
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { beginPurchase } from "@/lib/checkout/purchase";
import { catalogRateLimiter, cleanupRateLimitStore } from "@/lib/platform/rate-limit";

afterEach(() => vi.unstubAllEnvs());

describe("unavailable services", () => {
  it("distinguishes configuration from live monitoring", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    const html = renderToStaticMarkup(await StatusPage());
    expect(html).toContain("Live uptime, incidents and supplier stock are not monitored here");
    expect(html).toContain("Open for orders, not live uptime");
    expect(html).not.toContain("Gift cards");
  });

  it("does not claim number orders are live in preview", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://mock.invalid/db");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("FLEEXA_API_KEY", "test-only");
    const html = renderToStaticMarkup(await StatusPage());
    expect(html).toContain("Preview only");
    expect(html).not.toContain("Ordering configured");
  });

  it.each(["1", "true", "yes"])("does not let the listings override bypass the Vercel preview guard (%s)", (override) => {
    vi.stubEnv("DATABASE_URL", "postgres://mock.invalid/db");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("FORCE_LIVE_LISTINGS", override);
    expect(financialActionsUnavailable()).toBe(true);
  });

  it("refuses preview checkout before opening a supplier even when the listings override is set", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://mock.invalid/db");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("FORCE_LIVE_LISTINGS", "1");
    auth.current.mockResolvedValueOnce({ id: "preview-user" });
    const supplier = vi.fn(() => true);
    const request = new Request("https://pryva.test/api/orders", {
      method: "POST",
      headers: { origin: "https://pryva.test", "content-type": "application/json" },
      body: "{}",
    });
    const result = await beginPurchase(request, { bucket: "preview-test", supplierGate: { open: supplier, message: "unavailable" } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(503);
    expect(supplier).not.toHaveBeenCalled();
  });

  it("still blocks an unconfigured production database despite the listings override", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGHOST", "");
    vi.stubEnv("PGUSER", "");
    vi.stubEnv("AWS_REGION", "");
    vi.stubEnv("AWS_ROLE_ARN", "");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("FORCE_LIVE_LISTINGS", "1");
    expect(financialActionsUnavailable()).toBe(true);
  });

  it("keeps the existing override available to local development", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGHOST", "");
    vi.stubEnv("PGUSER", "");
    vi.stubEnv("AWS_REGION", "");
    vi.stubEnv("AWS_ROLE_ARN", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("FORCE_LIVE_LISTINGS", "1");
    expect(financialActionsUnavailable()).toBe(false);
  });

  it("does not mark preview rate-limit overflow as a provider outage", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGHOST", "");
    vi.stubEnv("PGUSER", "");
    vi.stubEnv("AWS_REGION", "");
    vi.stubEnv("AWS_ROLE_ARN", "");
    cleanupRateLimitStore();

    let sawUnavailable = false;
    for (let i = 0; i < 10_001; i++) {
      const result = await catalogRateLimiter(`overflow-${i}`);
      if (result.unavailable) {
        sawUnavailable = true;
        break;
      }
    }

    expect(sawUnavailable).toBe(false);
    cleanupRateLimitStore();
  });
});
