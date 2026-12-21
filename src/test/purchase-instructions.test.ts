import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { fieldsFor } from "@/lib/services/instructions";
import { guides } from "@/lib/services/default-instructions";
import { readInstructions, parseContent, parseTarget } from "@/lib/services/instruction-store";
import { POST } from "@/app/api/admin/instructions/route";
import { GET } from "@/app/api/orders/instructions/route";

const mocks = vi.hoisted(() => ({ db: undefined as unknown, user: { id: "", email: "operator@example.test" } }));
vi.mock("@/db", () => ({ get db() { return mocks.db; } }));
vi.mock("@/lib/platform/database-config", () => ({ persistentDatabaseConfigured: () => true }));
vi.mock("@/lib/identity/admin-auth", () => ({ authorizeAdminApi: async () => ({ user: mocks.user }) }));
vi.mock("@/lib/identity/auth", () => ({ requireAuthApi: async () => mocks.user }));
const pg = new PGlite();
beforeAll(async () => {
  mocks.db = drizzle(pg);
  mocks.user.id = randomUUID();
  await pg.exec(await readFile("migrations/0048_purchase_instructions.sql", "utf8"));
  await pg.exec(`CREATE TABLE admin_audit_log (id uuid, actor_id uuid, actor_email text, action text, target_type text, target_id text, summary text, created_at timestamptz);
    CREATE TABLE orders (id uuid, user_id uuid, reference text, service text, product_slug text, status text, provider text, refunded_at timestamptz);
    CREATE TABLE foxreload_quotes (order_id uuid, user_id uuid, product_id text);`);
}, 30000);
afterAll(() => pg.close());

const publish = (title: string, extra: Record<string, unknown> = {}) => POST(new Request("https://example.test/api/admin/instructions", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "accounts", channel: "", product: "",
    action: "publish", revision: null, content: { title, steps: ["Check your account."], private: "discard" }, ...extra }),
}));

it("publishes, resolves specificity, prevents stale edits and restores inherited guidance", async () => {
  expect((await publish("General")).status).toBe(200);
  expect((await publish("Duplicate")).status).toBe(409);
  await publish("Channel", { channel: "p1" });
  const target = { product: "p1:abc" };
  const { revision } = await (await publish("Product", target)).json();
  const load = () => readInstructions("accounts", "accounts", "p1:abc");
  expect(await load()).toEqual({ title: "Product", steps: ["Check your account."] });
  const edited = await (await publish("Revised", { ...target, revision })).json();
  expect((await publish("Lost", { ...target, revision })).status).toBe(409);
  expect((await load())?.title).toBe("Revised");
  expect((await publish("", { ...target, revision: edited.revision, action: "remove" })).status).toBe(200);
  expect((await load())?.title).toBe("Channel");
  expect((await readInstructions("accounts", "accounts", "p2:abc"))?.title).toBe("General");
  expect((await pg.query("select action from admin_audit_log")).rows).toHaveLength(5);
});

it("serves only the buyer’s settled guide, with no routing metadata", async () => {
  await publish("Game key", { kind: "gift-cards", product: "product-42" });
  const id = randomUUID();
  await pg.query("insert into orders values ($1,$2,'ORDER','gift-cards','digital-code','delivered','digital',null)", [id, mocks.user.id]);
  await pg.query("insert into foxreload_quotes values ($1,$2,'product-42')", [id, mocks.user.id]);
  const get = () => GET(new Request("https://example.test/api/orders/instructions?kind=gift-cards&reference=ORDER"));
  const response = await get();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ content: { title: "Game key", steps: ["Check your account."] } });
  await pg.exec("update orders set refunded_at=now()");
  expect((await get()).status).toBe(404);
  await pg.exec("update orders set refunded_at=null, user_id=gen_random_uuid()");
  expect((await get()).status).toBe(404);
});

it("rejects unsafe content, arbitrary destinations and invalid scope combinations", () => {
  for (const [kind, guide] of Object.entries(guides)) expect(parseContent(guide, kind as keyof typeof guides)).toBeTruthy();
  for (const title of ["<img>", "https://example.org", "supplier", "", "a".repeat(91)]) expect(parseContent({ title, steps: ["Step"] }, "accounts")).toBeNull();
  expect(parseContent({ ...guides.esim, link: "javascript:alert()" }, "esim")).toBeNull();
  expect(parseTarget({ kind: "social", channel: "p1", product: "" })).toBeNull();
  expect(parseTarget({ kind: "accounts", channel: "p1", product: "p2:xyz" })).toBeNull();
});

it("labels only verified layouts with a complete, unambiguous match", () => {
  const format = { layout: "email", separator: "|" } as const;
  expect(fieldsFor("user@example.test|sample", format)?.map(field => field.label)).toEqual(["Email", "Password"]);
  for (const raw of ["a|b", "user@example.test|", "user@example.test|a|b", "single"]) expect(fieldsFor(raw, format)).toBeNull();
  expect(fieldsFor("user@example.test|sample")).toBeNull();
});
