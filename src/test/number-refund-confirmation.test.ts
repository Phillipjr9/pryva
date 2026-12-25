import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { SINGLE_NUMBER_WINDOW } from "@/lib/services/refund-policy";

const mocks = vi.hoisted(() => ({ db: null as unknown, activation: vi.fn(), cancel: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return mocks.db; } }));
vi.mock("@/lib/providers/bitcall", async (original) => ({ ...(await original<typeof import("@/lib/providers/bitcall")>()), getBitcallOtpActivation: mocks.activation }));
vi.mock("@/lib/services/fulfillment", () => ({ cancelUpstream: mocks.cancel }));
let pg: PGlite;
let database: PgliteDatabase<typeof schema>;
let processAutoRefunds: typeof import("@/lib/services/auto-refund").processAutoRefunds;
const USER = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  pg = new PGlite();
  for (const file of (await readdir("migrations")).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort()) await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  database = drizzle(pg, { schema }); mocks.db = database;
  await database.insert(schema.users).values({ id: USER, name: "Test", email: "buyer@example.test", passwordHash: "hash", walletBalance: 10000 });
  ({ processAutoRefunds } = await import("@/lib/services/auto-refund"));
}, 60000);
afterAll(async () => { await pg?.close(); });
beforeEach(async () => {
  vi.clearAllMocks(); mocks.cancel.mockResolvedValue(true);
  await database.delete(schema.walletReservations); await database.delete(schema.walletTransactions); await database.delete(schema.orders);
  await database.update(schema.users).set({ walletBalance: 10000, walletReserved: 0 }).where(eq(schema.users.id, USER));
});
async function order(overrides: Partial<typeof schema.orders.$inferInsert> = {}) {
  const [row] = await database.insert(schema.orders).values({
    userId: USER, reference: "TEST-REFUND", service: "numbers", productSlug: "vn-ng", productName: "Number", planLabel: "Single", region: "Nigeria",
    duration: SINGLE_NUMBER_WINDOW, amount: 1000, status: "active", provider: "bitcall", providerRequestId: "activation-1", createdAt: new Date(Date.now() - 600000), ...overrides,
  }).returning();
  await database.insert(schema.walletTransactions).values({ userId: USER, orderId: row.id, type: "debit", amount: row.amount, balanceAfter: 10000, description: "Fixture", reference: "FIX-DEBIT" });
  return row;
}
const activation = (status: string, code: string | null = null) => ({ status, code });

describe("final number delivery confirmation", () => {
  it("releases the same order's hold in the refund transaction without a second credit", async () => {
    const row = await order();
    await database.update(schema.users).set({ walletReserved: 1000 }).where(eq(schema.users.id, USER));
    await database.insert(schema.walletReservations).values({ id: randomUUID(), userId: USER, requestId: randomUUID(), orderId: row.id, service: "numbers", amount: 1000, status: "held", fingerprint: "test" });
    mocks.activation.mockResolvedValue(activation("expired"));
    expect(await processAutoRefunds()).toEqual({ refunded: 1, cancelled: 1 });
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    const [account] = await database.select().from(schema.users);
    expect(account.walletBalance).toBe(11000);
    expect(account.walletReserved).toBe(0);
    expect((await database.select().from(schema.walletReservations))[0].status).toBe("released");
    expect((await database.select().from(schema.walletTransactions)).filter(entry => entry.type === "refund")).toHaveLength(1);
  });

  it("does not pay again when a refund exists but order status is stale", async () => {
    const row = await order();
    await database.insert(schema.walletTransactions).values({ userId: USER, orderId: row.id, type: "refund", amount: 1000, balanceAfter: 10000, description: "Prior credit", reference: "PRIOR" });
    mocks.activation.mockResolvedValue(activation("expired"));
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.users))[0].walletBalance).toBe(10000);
    expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it("preserves a code saved while checking an expired activation", async () => {
    const row = await order();
    mocks.activation.mockImplementationOnce(async () => {
      await database.update(schema.orders).set({ otpCode: "012345", status: "delivered" }).where(eq(schema.orders.id, row.id));
      return activation("expired");
    });
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.orders))[0].otpCode).toBe("012345");
    expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it("saves a code found after the window and does not refund", async () => {
    await order(); mocks.activation.mockResolvedValue(activation("received", "123456"));
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.orders))[0]).toMatchObject({ status: "delivered", otpCode: "123456" });
    expect((await database.select().from(schema.walletTransactions)).filter((entry) => entry.type === "refund")).toHaveLength(0);
    expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it.each(["pending", "delivered", "unknown"])("does not refund an unconfirmed %s outcome", async (status) => {
    await order(); mocks.activation.mockResolvedValue(activation(status));
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.orders))[0].status).toBe("active");
    expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it("does not refund if the provider cannot be read or the reference is missing", async () => {
    await order(); mocks.activation.mockRejectedValue(new Error("offline"));
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    await database.update(schema.orders).set({ providerRequestId: null });
    mocks.activation.mockClear();
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect(mocks.activation).not.toHaveBeenCalled();
  });
  it("shares a short provider-read lease between scheduled workers and retries after expiry", async () => {
    await order();
    mocks.activation.mockResolvedValue(activation("pending"));
    await Promise.all([processAutoRefunds(), processAutoRefunds()]);
    expect(mocks.activation).toHaveBeenCalledTimes(1);
    await database.update(schema.orders).set({refundCheckedAt: new Date(Date.now() - 91000)});
    mocks.activation.mockResolvedValue(activation("expired"));
    expect(await processAutoRefunds()).toEqual({refunded:1, cancelled:1});
    expect(mocks.activation).toHaveBeenCalledTimes(2);
  });
  it("rotates past 100 unconfirmed candidates so later orders are not starved", async () => {
    const createdAt = new Date(Date.now() - 600000);
    const rows = await database.insert(schema.orders).values(Array.from({ length: 101 }, (_, i) => ({
      userId: USER, reference: `FAIR-${i}`, service: "numbers" as const, productSlug: "vn-ng", productName: "Number", planLabel: "Single", region: "NG",
      duration: SINGLE_NUMBER_WINDOW, amount: 1000, status: "active", provider: "bitcall", providerRequestId: `activation-${i}`,
      createdAt: new Date(createdAt.getTime() + i),
    }))).returning();
    await database.insert(schema.walletTransactions).values({ userId: USER, orderId: rows[100].id, type: "debit", amount: 1000, balanceAfter: 10000, description: "Fixture", reference: "FAIR-DEBIT" });
    mocks.activation.mockImplementation(async (id: string) => activation(id === "activation-100" ? "expired" : "pending"));
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect(await processAutoRefunds()).toEqual({ refunded: 1, cancelled: 1 });
    expect((await database.select().from(schema.orders).where(eq(schema.orders.id, rows[100].id)))[0].status).toBe("refunded");
  });
  it("does not create money for an uncharged claimed order", async () => {
    await order();
    await database.delete(schema.walletTransactions);
    mocks.activation.mockResolvedValue(activation("expired"));
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.orders))[0].status).toBe("active");
    expect((await database.select().from(schema.users))[0].walletBalance).toBe(10000);
  });
  it.each(["expired", "cancelled"])("refunds a confirmed %s outcome once", async (status) => {
    await order({ status: "expired" }); mocks.activation.mockResolvedValue(activation(status));
    expect(await processAutoRefunds()).toEqual({ refunded: 1, cancelled: 1 });
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.users))[0].walletBalance).toBe(11000);
    expect((await database.select().from(schema.walletTransactions)).filter((entry) => entry.type === "refund")).toHaveLength(1);
  });
});

it("recognises a Fleexa refund behind a numeric response code, credits once and never re-cancels", async () => {
  const row = await order({ provider: "fleexa", providerRequestId: "sms6:abc", createdAt: new Date(Date.now()-60000), expiresAt: new Date(Date.now()-1000) });
  vi.stubEnv("FLEEXA_API_KEY", "fixture");
  const send = vi.fn(async () => Response.json({data:{requestId:"abc",code:200,status:"REFUNDED"}}));
  vi.stubGlobal("fetch",send);
  try {
    expect(await processAutoRefunds()).toEqual({ refunded:1, cancelled:0 });
    expect(await processAutoRefunds()).toEqual({ refunded:0, cancelled:0 });
    expect((await database.select().from(schema.users))[0].walletBalance).toBe(11000);
    expect((await database.select().from(schema.orders).where(eq(schema.orders.id,row.id)))[0].status).toBe("refunded");
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect((await database.select().from(schema.orders).where(eq(schema.orders.id,row.id)))[0].supplierRefundObservedAt).toBeInstanceOf(Date);
    const alerts = await database.select().from(schema.notifications).where(eq(schema.notifications.targetId, row.id));
    expect(alerts.filter(alert => alert.type === "order_refund")).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

vi.mock("@/lib/identity/auth", () => ({ getCurrentUser: async () => ({ id: USER }) }));
it("credits a confirmed early SMS6 refund through the owned order endpoint only once", async () => {
  const { POST } = await import("@/app/api/orders/[id]/refund/route");
  const row = await order({provider:"fleexa",providerRequestId:"sms6:early",createdAt:new Date(),expiresAt:new Date(Date.now()+600000)});
  vi.stubEnv("FLEEXA_API_KEY", "fixture");
  vi.stubGlobal("fetch",vi.fn(async () => Response.json({data:{request_id:"early",refunded:true}})));
  const check = () => POST(new Request("https://pryva.test/api/orders/"+row.id+"/refund", {method:"POST",headers:{host:"pryva.test",origin:"https://pryva.test","x-forwarded-proto":"https"}}),{params:Promise.resolve({id:row.id})});
  try {
    expect(await (await check()).json()).toMatchObject({ok:true,balance:11000});
    expect(await (await check()).json()).toMatchObject({settled:true});
    expect((await database.select().from(schema.walletTransactions)).filter(r => r.type === "refund")).toHaveLength(1);
    expect(mocks.cancel).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

describe("early automatic SMS6 refunds", () => {
  it("returns a supplier-confirmed refund before expiry without a customer action, once", async () => {
    const row = await order({ provider: "fleexa", providerRequestId: "sms6:early-auto", createdAt: new Date(), expiresAt: new Date(Date.now() + 600000) });
    vi.stubEnv("FLEEXA_API_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { request_id: "early-auto", refunded: true } })));
    try {
      const results = await Promise.all([processAutoRefunds(), processAutoRefunds()]);
      expect(results.reduce((sum, value) => sum + value.refunded, 0)).toBe(1);
      expect((await database.select().from(schema.users))[0].walletBalance).toBe(11000);
      expect((await database.select().from(schema.walletTransactions)).filter(entry => entry.type === "refund")).toHaveLength(1);
      expect((await database.select().from(schema.orders).where(eq(schema.orders.id, row.id)))[0]).toMatchObject({ status: "refunded", otpCode: null });
      expect(mocks.cancel).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });

  it.each(["PENDING", "EXPIRED"])("does not refund early from %s without a confirmed supplier refund", async (status) => {
    await order({ provider: "fleexa", providerRequestId: "sms6:early-wait", createdAt: new Date(), expiresAt: new Date(Date.now() + 600000) });
    vi.stubEnv("FLEEXA_API_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { request_id: "early-wait", status } })));
    try {
      expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
      expect((await database.select().from(schema.users))[0].walletBalance).toBe(10000);
      expect(mocks.cancel).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });

  it("never refunds an order with a recorded delivery timestamp even if its code field is empty", async () => {
    await order({ provider: "fleexa", providerRequestId: "sms6:delivered", createdAt: new Date(), expiresAt: new Date(Date.now() + 600000), codeReceivedAt: new Date() });
    vi.stubEnv("FLEEXA_API_KEY", "fixture");
    const fetcher = vi.fn(async () => Response.json({ data: { request_id: "delivered", refunded: true } }));
    vi.stubGlobal("fetch", fetcher);
    try {
      expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
      expect(fetcher).not.toHaveBeenCalled();
      expect((await database.select().from(schema.users))[0].walletBalance).toBe(10000);
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
});

it("credits at most once when the automatic sweep races a customer refund check", async () => {
  const { POST } = await import("@/app/api/orders/[id]/refund/route");
  const row = await order({ provider: "fleexa", providerRequestId: "sms6:race", createdAt: new Date(), expiresAt: new Date(Date.now() + 600000) });
  vi.stubEnv("FLEEXA_API_KEY", "fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { request_id: "race", refunded: true } })));
  try {
    const request = new Request(`https://pryva.test/api/orders/${row.id}/refund`, { method: "POST", headers: { host: "pryva.test", origin: "https://pryva.test", "x-forwarded-proto": "https" } });
    await Promise.all([processAutoRefunds(), POST(request, { params: Promise.resolve({ id: row.id }) })]);
    expect((await database.select().from(schema.users))[0].walletBalance).toBe(11000);
    expect((await database.select().from(schema.walletTransactions)).filter(entry => entry.type === "refund")).toHaveLength(1);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

it("does not refund an early supplier return without a matching customer debit", async () => {
  await order({ provider: "fleexa", providerRequestId: "sms6:no-debit", createdAt: new Date(), expiresAt: new Date(Date.now() + 600000) });
  await database.delete(schema.walletTransactions);
  vi.stubEnv("FLEEXA_API_KEY", "fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { request_id: "no-debit", refunded: true } })));
  try {
    expect(await processAutoRefunds()).toEqual({ refunded: 0, cancelled: 0 });
    expect((await database.select().from(schema.users))[0].walletBalance).toBe(10000);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

it("uses the recorded expiry for code recovery against PostgreSQL", async () => {
  const now = Date.now();
  const base = { userId: USER, service: "numbers" as const, productSlug: "vn-ng", productName: "Number", planLabel: "Single", region: "Nigeria", duration: SINGLE_NUMBER_WINDOW, amount: 1000, status: "active", provider: "bitcall" };
  await database.insert(schema.orders).values([
    { ...base, reference: "RECOVERY-LONG", providerRequestId: "long-window", createdAt: new Date(now - 10 * 60_000), expiresAt: new Date(now + 10 * 60_000) },
    { ...base, reference: "RECOVERY-EXPIRED", providerRequestId: "expired-window", createdAt: new Date(now - 3 * 60_000), expiresAt: new Date(now - 60_000) },
    { ...base, reference: "RECOVERY-NO-EXPIRY", providerRequestId: "old-without-expiry", createdAt: new Date(now - 10 * 60_000), expiresAt: null },
  ]);
  mocks.activation.mockResolvedValue({ status: "received", code: "123456" });
  const { sweepPendingNumberCodes } = await import("@/lib/services/numbers/number-code-sync");
  expect(await sweepPendingNumberCodes()).toMatchObject({ checked: 1, delivered: 1 });
  expect(mocks.activation).toHaveBeenCalledOnce();
  expect(mocks.activation).toHaveBeenCalledWith("long-window");
  const rows = await database.select().from(schema.orders);
  expect(rows.find(row => row.reference === "RECOVERY-LONG")?.otpCode).toBe("123456");
  expect(rows.find(row => row.reference === "RECOVERY-EXPIRED")?.otpCode).toBeNull();
  expect(rows.find(row => row.reference === "RECOVERY-NO-EXPIRY")?.otpCode).toBeNull();
});
