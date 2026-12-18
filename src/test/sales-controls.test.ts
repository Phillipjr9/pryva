import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/integrations/sales/route";
import { applySalesControls, blocked, readControls, salesPaused } from "@/lib/services/sales-controls";
import { checkFunding, savedChecks } from "@/lib/admin/feed-warnings";

const mocks = vi.hoisted(() => ({ db: undefined as unknown, preview: false, limit: vi.fn(), balance: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return mocks.db; } }));
vi.mock("@/lib/platform/database-config", () => ({ persistentDatabaseConfigured: () => true }));
vi.mock("@/lib/platform/financial-environment", () => ({ financialActionsUnavailable: () => mocks.preview }));
vi.mock("@/lib/identity/admin-auth", () => ({ authorizeAdminApi: async () => ({ user: { id: randomUUID(), email: "operator@example.test" } }) }));
vi.mock("@/lib/platform/rate-limit", () => ({ createRateLimiter: () => mocks.limit }));
vi.mock("@/lib/admin/supplier-monitor", () => ({ monitoredFeeds: () => [
  { id: "a", configured: true, balance: mocks.balance }, { id: "b", configured: false, balance: mocks.balance },
  { id: "c", configured: true, balance: async () => { throw new Error("private request details"); } },
] }));
const pg = new PGlite();
beforeAll(async () => {
  mocks.db = drizzle(pg);
  await pg.exec(`CREATE TABLE orders (id serial primary key, service text, product_slug text, provider text, status text);
    CREATE TABLE admin_audit_log (id uuid, actor_id uuid, actor_email text, action text, target_type text, target_id text, summary text, created_at timestamptz);`);
  await pg.exec(await readFile("migrations/0049_sales_controls.sql", "utf8"));
  await pg.exec(await readFile("migrations/0053_core_visibility.sql", "utf8"));
  await pg.exec("CREATE TABLE users (id serial primary key, name text)");
  await pg.exec(await readFile("migrations/0054_emergency_controls.sql", "utf8"));
}, 30000);
afterAll(() => pg.close());
beforeEach(async () => {
  mocks.preview = false;
  await pg.exec("TRUNCATE orders, admin_audit_log, feed_checks; UPDATE sales_controls SET paused='[]'");
});
async function toggle(key: string, pause = true, revision?: string) {
  return POST(new Request("https://example.test/api/admin/integrations/sales", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, pause, revision: revision ?? (await readControls())?.revision }) }));
}

it("checks source plus service, rejects stale edits and audits changes", async () => {
  const original = await readControls();
  expect((await toggle("source:bitcall")).status).toBe(200);
  expect((await toggle("esim", true, original?.revision)).status).toBe(409);
  expect(await salesPaused("esim", "source:bitcall")).toBe(true);
  expect(await salesPaused("esim", "source:foxreload")).toBe(true);
  expect(await salesPaused(["rentals", "otp"])).toBe(false);
  expect(await salesPaused("rentals")).toBe(false);
  expect((await toggle("esim")).status).toBe(200);
  expect((await toggle("source:bitcall", false)).status).toBe(200);
  expect(await salesPaused("esim", "source:bitcall")).toBe(true);
  expect((await pg.query("select * from admin_audit_log")).rows).toHaveLength(3);
  expect((await toggle("unknown")).status).toBe(400);
  mocks.preview = true;
  expect((await toggle("stars")).status).toBe(503);
});

it("blocks late claims, not fulfilment or different services", async () => {
  const claim = "insert into orders(service,product_slug,provider) values ('subscriptions','telegram-stars','foxreload')";
  await pg.exec(claim);
  await toggle("stars");
  await expect(pg.exec(claim)).rejects.toThrow(/temporarily paused/);
  await pg.exec("update orders set status='delivered'");
  await pg.exec("insert into orders(service,product_slug,provider) values ('subscriptions','login-topup','foxreload')");
  await toggle("source:p1");
  await expect(pg.exec("insert into orders(service,product_slug,provider) values ('accounts','p1:123','accounts')")).rejects.toThrow(/paused/);
  await pg.exec("insert into orders(service,product_slug,provider) values ('accounts','p2:123','accounts')");
  await toggle("stars", false);
  await pg.exec(claim);
});

it("keeps partial routes available and fails closed on an unreadable switchboard", async () => {
  expect(blocked(["source:p1"], "accounts")).toBe(false);
  expect(blocked(["source:p1", "source:p2"], "accounts")).toBe(true);
  await toggle("otp");
  const [entry] = await applySalesControls([{ id: "verification", label: "SMS", state: "buy", detail: "" }]);
  expect(entry.state).toBe("paused");
  await pg.exec(`update sales_controls set paused='["invalid"]'`);
  expect(await salesPaused("social")).toBe(true);
});

it("stores low balance and sanitized failure alerts without probing disabled feeds or previews", async () => {
  mocks.preview = true;
  await checkFunding();
  expect(mocks.limit).not.toHaveBeenCalled();
  mocks.preview = false;
  mocks.limit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false });
  mocks.balance.mockResolvedValue("Low balance · 0 USD");
  await checkFunding(); await checkFunding();
  expect(mocks.balance).toHaveBeenCalledTimes(1);
  const alerts = await savedChecks();
  expect(alerts).toHaveLength(2);
  expect(alerts.every(item => item.warning)).toBe(true);
  expect(JSON.stringify(alerts)).not.toContain("private request details");
});

it("hides launch extras by default and lets admins publish without lifting a sales pause", async () => {
  const { storefrontHidden } = await import("@/lib/services/storefront");
  const { visibleItem, visibleDigital } = await import("@/lib/services/visibility");
  expect(await storefrontHidden()).toEqual(expect.arrayContaining(["bulk", "scheduled", "data", "gift-cards", "games", "prepaid", "subscriptions", "topups", "tools"]));
  expect((await toggle("codes")).status).toBe(200);
  expect((await toggle("show:gift-cards")).status).toBe(200);
  expect(visibleDigital(await storefrontHidden(), "Amazon Gift Card", "codes")).toBe(false);
  expect(await salesPaused("codes")).toBe(true);
  expect((await toggle("show:gift-cards", false)).status).toBe(200);
  expect(visibleDigital(await storefrontHidden(), "Amazon Gift Card", "codes")).toBe(false);
  expect(visibleDigital(await storefrontHidden(), "US eSIM", "esims")).toBe(true);
  expect((await toggle("show:bulk")).status).toBe(200);
  expect(visibleItem(await storefrontHidden(), { category: "tools", id: "bulk-orders" })).toBe(true);
  expect(visibleItem(await storefrontHidden(), { category: "tools", id: "scheduled-orders" })).toBe(false);
  expect((await toggle("show:unknown")).status).toBe(400);
});

it("independently hides all core services, keeping purchase pauses and existing deliveries intact", async () => {
  const { storefrontHidden } = await import("@/lib/services/storefront");
  const { coreServices, published, visibleItem } = await import("@/lib/services/visibility");
  const claim = "insert into orders(service,product_slug,provider) values ('numbers','vn-ng','bitcall')";
  await pg.exec(claim);
  for (const id of Object.keys(coreServices)) {
    const key = `hide:${id}`;
    expect(published(key, false)).toBe(true);
    expect((await toggle(key)).status).toBe(200);
    const hidden = await storefrontHidden();
    expect(hidden).toContain(id);
    if (id === "verification") {
      expect(visibleItem(hidden, { category: "numbers", id: "plan-vn-ng", tag: "Single use" })).toBe(false);
      expect(visibleItem(hidden, { category: "numbers", id: "plan-rent-ng-30", tag: "Rental" })).toBe(true);
      expect(await salesPaused("otp")).toBe(true);
      expect(await salesPaused("rentals")).toBe(false);
      await expect(pg.exec(claim)).rejects.toThrow(/paused/);
      await pg.exec("update orders set status='delivered'");
    }
    expect((await toggle(key, false)).status).toBe(200);
    expect((await storefrontHidden()).includes(id)).toBe(id === "stars");
  }
  await toggle("stars");
  await toggle("hide:stars");
  await toggle("hide:stars", false);
  expect(await salesPaused("stars")).toBe(true);
  expect((await pg.query<{action: string}>("select action from admin_audit_log where target_id='hide:stars' order by created_at")).rows.map(row => row.action)).toEqual(["service.hide", "service.show", "service.hide", "service.show"]);
});

it("pauses only new claims and registrations, preserving earlier lane pauses", async () => {
  const { registrationPaused } = await import("@/lib/services/sales-controls");
  const claim = "insert into orders(service,product_slug,provider) values ('numbers','vn-ng','fleexa')";
  await pg.exec(claim + "; insert into users(name) values ('existing')");
  await toggle("social");
  expect((await toggle("emergency:orders")).status).toBe(200);
  expect(await salesPaused("otp")).toBe(true);
  expect(await registrationPaused()).toBe(false);
  await expect(pg.exec(claim)).rejects.toThrow(/paused/i);
  await toggle("emergency:signup");
  expect(await registrationPaused()).toBe(true);
  await expect(pg.exec("insert into users(name) values ('new')")).rejects.toThrow(/paused/i);
  await pg.exec("update users set name='changed'; update orders set status='delivered'");
  await toggle("emergency:orders", false);
  await pg.exec(claim);
  expect(await salesPaused("social")).toBe(true);
  expect(await registrationPaused()).toBe(true);
  await toggle("emergency:signup", false);
  await pg.exec("insert into users(name) values ('new')");
});
