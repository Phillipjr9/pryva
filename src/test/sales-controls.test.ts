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
  expect(await salesPaused("esim", "source:foxreload")).toBe(false);
  expect(await salesPaused(["rentals", "otp"])).toBe(true);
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
