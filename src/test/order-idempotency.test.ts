vi.mock("@/lib/services/numbers/otp-route", () => ({ otpRoute: () => "bitcall" }));
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { SINGLE_NUMBER_WINDOW, SINGLE_NUMBER_DISPLAY_DURATION } from "@/lib/services/refund-policy";
import * as schema from "@/db/schema";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // Injected in beforeAll: this test needs a database that really rolls back.
  db: null as unknown,
  currentUser: vi.fn(),
  fulfillPlan: vi.fn(),
  findOtpOffer: vi.fn(),
  cancelUpstream: vi.fn(),
  rateLimit: vi.fn(),
  scheduleWalletEmails: vi.fn(),
}));
vi.mock("@/db", () => ({ get db() { return mocks.db; } }));
vi.mock("@/lib/identity/auth", () => ({ getCurrentUser: mocks.currentUser, requireAuthApi: mocks.currentUser }));
vi.mock("@/lib/services/fulfillment", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/fulfillment")>();
  return { ...actual, fulfillPlan: mocks.fulfillPlan, cancelUpstream: mocks.cancelUpstream };
});
vi.mock("@/lib/services/numbers/otp-catalog", () => ({ findOtpCheckoutOffer: mocks.findOtpOffer }));
vi.mock("@/lib/email/schedule-wallet-emails", () => ({ scheduleWalletEmails: mocks.scheduleWalletEmails }));
vi.mock("@/lib/platform/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/platform/rate-limit")>();
  return { ...actual, purchaseRateLimiter: mocks.rateLimit };
});

// PGlite, not the in-memory preview adapter: that adapter implements
// transaction() as a bare callback with no rollback (src/db/index.ts:891), so it
// cannot verify the one guarantee this file exists to protect.
let pg: PGlite;
let database: PgliteDatabase<typeof schema>;
let POST: typeof import("@/app/api/orders/route").POST;
let GET: typeof import("@/app/api/orders/route").GET;
let findPlan: typeof import("@/lib/services/catalog").findPlan;

const USER = "11111111-1111-4111-8111-111111111111";
const SLUG = "vn-ng";
const MIGRATIONS = [
  "0000_base_schema.sql", "0001_google_subject.sql", "0002_shared_rate_limits.sql",
  "0003_withdrawal_idempotency.sql", "0004_paystack_transfer_reference.sql",
  "0005_wallet_email_outbox.sql", "0006_order_idempotency.sql",
  "0007_order_reconciliation_note.sql",
  "0008_order_provider_cost.sql",
  "0009_password_reset_tokens.sql",
  "0010_order_provider_no_default.sql", "0011_email_verification.sql", "0012_topup_payer_name.sql", "0013_disposable_inboxes.sql", "0014_admin_audit_log.sql", "0015_two_factor.sql", "0016_product_reviews.sql", "0017_login_lockout.sql", "0018_reconciliation_runs.sql", "0019_support_tickets.sql", "0020_webauthn.sql", "0021_referrals.sql", "0022_fraud.sql", "0023_boost_orders.sql", "0024_account_deletions.sql", "0025_account_deletion_forfeiture.sql", "0026_webhook_events.sql", "0027_esim_credentials.sql", "0028_esim_delivery_email.sql", "0029_notification_gaps.sql", "0030_payout_name_approvals.sql", "0031_email_delivery_events.sql", "0032_welcome_verified_emails.sql", "0033_account_activity_emails.sql", "0034_customer_activity_emails.sql", "0035_admin_bans.sql", "0035_code_received_at.sql", "0036_account_suspension.sql", "0037_gift_card_request_id.sql", "0038_referral_credit_provenance.sql", "0039_refund_check_fairness.sql", "0040_bulk_batch_claims.sql", "0041_foxreload_quotes.sql", "0042_foxreload_quote_terms.sql", "0043_foxreload_client_code.sql", "0044_scale_indexes.sql", "0045_shared_catalog_snapshots.sql", "0046_proxy_slots.sql", "0047_wallet_reservations.sql", "0048_purchase_instructions.sql", "0049_sales_controls.sql", "0050_order_support.sql", "0051_delivery_alerts.sql", "0052_expiry_email.sql", "0053_core_visibility.sql", "0054_emergency_controls.sql", "0055_financial_evidence.sql", "0056_gmail_signup.sql",
];

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgres://embedded-test/db");
  pg = new PGlite();
  for (const file of MIGRATIONS) {
    await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  database = drizzle(pg, { schema });
  mocks.db = database;
  ({ findPlan } = await import("@/lib/services/catalog"));
  ({ POST, GET } = await import("@/app/api/orders/route"));
  await database.insert(schema.users).values({
    id: USER, name: "Buyer", email: "buyer@example.com", passwordHash: "hash", walletBalance: 500_000,
  });
});
afterAll(async () => { vi.unstubAllEnvs(); await pg?.close(); });

function purchase(body: unknown) {
  return new Request("https://pryva.test/api/orders", {
    method: "POST",
    headers: {
      host: "pryva.test", "x-forwarded-proto": "https",
      origin: "https://pryva.test", "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

const walletBalance = async () => {
  const [row] = await database.select({ balance: schema.users.walletBalance })
    .from(schema.users).where(eq(schema.users.id, USER)).limit(1);
  return row?.balance ?? 0;
};
const ledgerCount = async () =>
  (await database.select().from(schema.walletTransactions)
    .where(eq(schema.walletTransactions.userId, USER))).length;
const ordersFor = async (requestId: string) =>
  (await database.select().from(schema.orders).where(eq(schema.orders.userId, USER)))
    .filter((order) => order.requestId === requestId);

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.rateLimit.mockResolvedValue({ allowed: true, unavailable: false });
  mocks.currentUser.mockResolvedValue({ id: USER, walletBalance: 500_000, email: "buyer@example.com" });
  mocks.fulfillPlan.mockResolvedValue({
    provider: "fleexa", providerCostNgn: 900, providerRequestId: "req-1",
    referenceCode: "+2348000000000",
    otpCode: null, expiresAt: new Date(Date.now() + 20 * 60_000),
  });
  mocks.findOtpOffer.mockResolvedValue({
    listing: { id: `otp-${"a".repeat(24)}`, app: "WhatsApp", countryCode: "ng", countryName: "Nigeria", plan: findPlan(SLUG), priceNgn: findPlan(SLUG)!.price, purchasable: true },
    errorCode: null,
  });
  mocks.cancelUpstream.mockResolvedValue(false);
  await database.delete(schema.walletTransactions);
  await database.delete(schema.orders);
  await database.update(schema.users).set({ walletBalance: 500_000, suspendedAt: null }).where(eq(schema.users.id, USER));
});

describe("purchase isolation", () => {
  it("refuses supplier purchases in Vercel preview even with a persistent database and funded wallet", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    try {
      const response = await POST(purchase({ planSlug: SLUG, requestId: crypto.randomUUID() }));
      expect(response.status).toBe(503);
      expect(mocks.fulfillPlan).not.toHaveBeenCalled();
      expect(await walletBalance()).toBe(500_000);
      expect(await ledgerCount()).toBe(0);
    } finally { vi.stubEnv("VERCEL_ENV", ""); }
  });

  it("refuses purchases when only the in-memory database exists", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGHOST", "");
    try {
      const response = await POST(purchase({ planSlug: SLUG, requestId: crypto.randomUUID() }));
      expect(response.status).toBe(503);
      expect(mocks.fulfillPlan).not.toHaveBeenCalled();
      expect(await walletBalance()).toBe(500_000);
      expect(await ledgerCount()).toBe(0);
    } finally { vi.stubEnv("DATABASE_URL", "postgres://embedded-test/db"); }
  });
});

describe("customer order API disclosure", () => {
  it("does not return supplier routing, wholesale cost, or reconciliation internals", async () => {
    await database.insert(schema.orders).values({
      reference: "PRY-PRIVATE-1", userId: USER, requestId: crypto.randomUUID(), service: "numbers",
      productSlug: SLUG, productName: "WhatsApp", planLabel: "NG single use", region: "Nigeria",
      duration: "Single-use", amount: 1340, status: "review", provider: "bitcall",
      providerCostNgn: 900, providerRequestId: "private-activation-id",
      reconciliationNote: "private internal note",
    });

    const body = await (await GET()).json();
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("bitcall");
    expect(serialized).not.toContain("providerCostNgn");
    expect(serialized).not.toContain("providerRequestId");
    expect(serialized).not.toContain("private-activation-id");
    expect(serialized).not.toContain("reconciliationNote");
    expect(body.orders[0]).toMatchObject({ productName: "WhatsApp", status: "review" });
  });
});

describe("recorded unit cost", () => {
  it("persists what the unit actually cost so real margin is measurable", async () => {
    const requestId = crypto.randomUUID();
    const body = await (await POST(purchase({ planSlug: SLUG, requestId }))).json();
    const [row] = await ordersFor(requestId);

    // Wholesale cost is recorded for the owner and must never reach the buyer:
    // the receipt is an explicit field allowlist, and this keeps it that way.
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("providerCostNgn");
    expect(serialized).not.toContain('"provider"');
    // Match a whole JSON value, not a coincidental "900" inside a random UUID.
    // Keep checking both numeric and string representations of the cost.
    const exactCost = /(?:^|[:,\[])(?:900|"900")(?=[,\]}])/;
    expect('{"cost":900}').toMatch(exactCost);
    expect('{"cost":"900"}').toMatch(exactCost);
    expect('{"id":"a-9002"}').not.toMatch(exactCost);
    expect(serialized).not.toMatch(exactCost);
    expect(Object.keys(body).sort()).toEqual(["balance", "ok", "order", "pending", "replayed"]);
    expect(Object.keys(body.order).sort()).toEqual(["amount", "id", "planLabel", "productName", "reference", "service", "status"]);
    expect(body.order.amount).toBe(findPlan(SLUG)!.price);

    // The cost sheet holds planned prices; only this column holds what the
    // supplier really charged, which is the only honest basis for margin.
    expect(row.providerCostNgn).toBe(900);
    expect(row.amount).toBe(findPlan(SLUG)!.price);
  });

  it("records an unknown cost as null rather than zero", async () => {
    mocks.fulfillPlan.mockResolvedValue({
      provider: "fleexa", providerCostNgn: null, providerRequestId: "req-2",
      referenceCode: "+2348000000001", otpCode: null,
      expiresAt: new Date(Date.now() + 20 * 60_000),
    });
    const requestId = crypto.randomUUID();
    await POST(purchase({ planSlug: SLUG, requestId }));
    const [row] = await ordersFor(requestId);

    // Zero would read as "this unit was free" and report a 100% margin on a
    // sale whose real cost was simply never observed. Null keeps the two apart.
    expect(row.providerCostNgn).toBeNull();
  });
});

describe("rental purchase claims", () => {
  it("claims before a rental call and replays the same key while the call is in flight", async () => {
    const requestId = crypto.randomUUID();
    let finish!: (value: unknown) => void;
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onRentalAttempt: () => Promise<void> }) => {
      await options.onRentalAttempt();
      return new Promise((resolve) => { finish = resolve; });
    });
    const first = POST(purchase({ planSlug: "rent-ng-30", requestId }));
    await vi.waitFor(() => expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1));
    expect((await ordersFor(requestId))[0]).toMatchObject({ status: "review", provider: "fleexa" });
    const replay = await POST(purchase({ planSlug: "rent-ng-30", requestId }));
    expect(replay.status).toBe(200);
    expect((await replay.json()).pending).toBe(true);
    finish({ provider: "fleexa", providerCostNgn: 900, providerRequestId: "rental-1", referenceCode: "+2348000000000", otpCode: null, expiresAt: new Date() });
    expect((await first).status).toBe(200);
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
    expect(await ledgerCount()).toBe(1);
  });
  it("holds an uncertain rental for review, without a second purchase or charge", async () => {
    const requestId = crypto.randomUUID();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onRentalAttempt: () => Promise<void> }) => {
      await options.onRentalAttempt();
      throw new Error("response lost");
    });
    expect((await POST(purchase({ planSlug: "rent-ng-30", requestId }))).status).toBe(202);
    expect((await ordersFor(requestId))[0].status).toBe("review");
    expect((await POST(purchase({ planSlug: "rent-ng-30", requestId }))).status).toBe(200);
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
    expect(await ledgerCount()).toBe(0);
  });
  it("keeps an accepted rental reference in review if the receipt is incomplete", async () => {
    const requestId = crypto.randomUUID();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onRentalAttempt: () => Promise<void>; onRentalAccepted: (id: string) => Promise<void> }) => {
      await options.onRentalAttempt();
      await options.onRentalAccepted("partial-rental-reference");
      throw new Error("receipt has no phone number");
    });
    expect((await POST(purchase({ planSlug: "rent-ng-30", requestId }))).status).toBe(202);
    expect((await ordersFor(requestId))[0]).toMatchObject({ status: "review", providerRequestId: "partial-rental-reference" });
    expect(await ledgerCount()).toBe(0);
    expect((await POST(purchase({ planSlug: "rent-ng-30", requestId }))).status).toBe(200);
    expect(mocks.fulfillPlan).toHaveBeenCalledOnce();
  });

  it("rejects a reused key with a different plan or app offer", async () => {
    const requestId = crypto.randomUUID();
    expect((await POST(purchase({ planSlug: SLUG, requestId }))).status).toBe(200);
    expect((await POST(purchase({ planSlug: "rent-ng-30", requestId }))).status).toBe(409);
    expect((await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: `otp-${"a".repeat(24)}` }))).status).toBe(409);
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
  });
});

describe("app-specific OTP purchase claims", () => {
  const offerId = `otp-${"a".repeat(24)}`;

  it.each([undefined, 1058, 1600])("rejects missing or changed consent (%s) before any claim", async expectedPriceNgn => {
    const requestId = crypto.randomUUID();
    mocks.findOtpOffer.mockResolvedValueOnce({ listing: { priceNgn: 1570, purchasable: true }, errorCode: null });
    const response = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn }));
    expect(response.status).toBe(409);
    expect(await ordersFor(requestId)).toHaveLength(0);
    expect(mocks.fulfillPlan).not.toHaveBeenCalled();
    expect(await ledgerCount()).toBe(0);
  });

  it("requires explicit price consent even when the live quote matches the base plan", async () => {
    const requestId = crypto.randomUUID();
    const response = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId }));
    expect(response.status).toBe(409);
    expect(await ordersFor(requestId)).toHaveLength(0);
    expect(mocks.fulfillPlan).not.toHaveBeenCalled();
    expect(await ledgerCount()).toBe(0);
  });

  it("claims before the Bitcall attempt, stores the provider reference, then charges once", async () => {
    const requestId = crypto.randomUUID();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { otpOfferId: string; onOtpAttempt: () => Promise<void>; onOtpAccepted: (id: string) => Promise<void> }) => {
      expect(options.otpOfferId).toBe(offerId);
      await options.onOtpAttempt();
      await options.onOtpAccepted("activation-1");
      return {
        provider: "bitcall", providerCostNgn: 900, providerRequestId: "activation-1",
        referenceCode: "+2348000000000", otpCode: null, expiresAt: new Date(Date.now() + 20 * 60_000),
      };
    });

    const firstResponse = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn: findPlan(SLUG)!.price }));
    const first = await firstResponse.json();
    const [saved] = await ordersFor(requestId);

    expect(firstResponse.status).toBe(200);
    expect(first.order).toMatchObject({ productName: "WhatsApp", status: "active" });
    expect(findPlan(SLUG)!.duration).toBe(SINGLE_NUMBER_DISPLAY_DURATION);
    expect(saved).toMatchObject({ provider: "bitcall", providerRequestId: "activation-1", status: "active", duration: SINGLE_NUMBER_WINDOW });
    expect(mocks.findOtpOffer).toHaveBeenCalledWith("ng", offerId, { refresh: true });
    expect(await ledgerCount()).toBe(1);
    expect(500_000 - (await walletBalance())).toBe(findPlan(SLUG)!.price);

    const replay = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn: findPlan(SLUG)!.price }));
    expect(replay.status).toBe(200);
    expect((await replay.json()).order.id).toBe(first.order.id);
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
    expect(await ledgerCount()).toBe(1);
  });

  it("cancels an app claim without a wallet charge if the exact-offer read fails before purchase", async () => {
    const { FleexaError } = await import("@/lib/providers/fleexa");
    mocks.fulfillPlan.mockRejectedValueOnce(new FleexaError("offer could not be confirmed", 503, "OTP_CONFIRMATION_UNAVAILABLE"));
    const requestId = crypto.randomUUID();
    const response = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn: findPlan(SLUG)!.price }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, safeToRetry: true });
    expect((await ordersFor(requestId))[0]).toMatchObject({ status: "cancelled", providerRequestId: null });
    expect(await walletBalance()).toBe(500_000);
    expect(await ledgerCount()).toBe(0);
    expect(mocks.cancelUpstream).not.toHaveBeenCalled();
  });

  it("preserves the first accepted reference if the final receipt disagrees", async () => {
    const requestId = crypto.randomUUID();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onOtpAttempt: () => Promise<void>; onOtpAccepted: (id: string) => Promise<void> }) => {
      await options.onOtpAttempt();
      await options.onOtpAccepted("original-activation");
      return { providerRequestId: "different-activation", referenceCode: "+2348000000000" };
    });
    const submit = () => POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn: findPlan(SLUG)!.price }));
    expect((await submit()).status).toBe(202);
    expect(await (await submit()).json()).toMatchObject({ pending: true, replayed: true });
    expect((await ordersFor(requestId))[0]).toMatchObject({ status: "review", providerRequestId: "original-activation" });
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
    expect(await ledgerCount()).toBe(0);
  });

  it("holds an ambiguous provider outcome for review without charging or retrying", async () => {
    const requestId = crypto.randomUUID();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onOtpAttempt: () => Promise<void> }) => {
      await options.onOtpAttempt();
      throw new Error("provider response was lost");
    });

    const firstResponse = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn: findPlan(SLUG)!.price }));
    const first = await firstResponse.json();
    const [saved] = await ordersFor(requestId);

    expect(firstResponse.status).toBe(202);
    expect(first).toMatchObject({ ok: true, pending: true, order: { status: "review" } });
    expect(saved).toMatchObject({ status: "review", provider: "bitcall" });
    expect(await ledgerCount()).toBe(0);
    expect(await walletBalance()).toBe(500_000);

    const replay = await POST(purchase({ planSlug: SLUG, requestId, otpOfferId: offerId, expectedPriceNgn: findPlan(SLUG)!.price }));
    expect(replay.status).toBe(200);
    expect((await replay.json())).toMatchObject({ pending: true, order: { id: saved.id, status: "review" } });
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
    expect(await ledgerCount()).toBe(0);
  });
});

describe("purchase idempotency", () => {
  it("replays a retried attempt instead of buying a second number", async () => {
    const requestId = crypto.randomUUID();
    const firstBody = await (await POST(purchase({ planSlug: SLUG, requestId }))).json();
    const second = await POST(purchase({ planSlug: SLUG, requestId }));
    const secondBody = await second.json();

    expect(second.status).toBe(200);
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(1);
    expect(secondBody.order.id).toBe(firstBody.order.id);
    expect(secondBody.order.reference).toBe(firstBody.order.reference);
    expect(firstBody.replayed).toBe(false);
    expect(secondBody.replayed).toBe(true);
    expect(await ordersFor(requestId)).toHaveLength(1);
    expect(500_000 - (await walletBalance())).toBe(findPlan(SLUG)!.price);
  });

  it("treats a separate attempt for the same plan as a separate purchase", async () => {
    // Buying the same plan twice in a row is legitimate for virtual numbers, so
    // deduping on plan or elapsed time would wrongly swallow a real order.
    const firstBody = await (await POST(purchase({ planSlug: SLUG, requestId: crypto.randomUUID() }))).json();
    const secondBody = await (await POST(purchase({ planSlug: SLUG, requestId: crypto.randomUUID() }))).json();
    expect(mocks.fulfillPlan).toHaveBeenCalledTimes(2);
    expect(firstBody.order.id).not.toBe(secondBody.order.id);
    expect(500_000 - (await walletBalance())).toBe(findPlan(SLUG)!.price * 2);
  });

  it("refuses a purchase with no usable key, before buying anything", async () => {
    expect((await POST(purchase({ planSlug: SLUG }))).status).toBe(400);
    expect((await POST(purchase({ planSlug: SLUG, requestId: "not-a-uuid" }))).status).toBe(400);
    expect(mocks.fulfillPlan).not.toHaveBeenCalled();
    expect(await ledgerCount()).toBe(0);
  });

  it("leaves no order row and no charge when the wallet cannot pay", async () => {
    // The regression this guards: the row used to be inserted first and deleted
    // only if the debit failed, so a crash in between left an undebited order
    // that the refund sweep would later credit back as money never taken.
    const requestId = crypto.randomUUID();
    await database.update(schema.users).set({ walletBalance: 0 }).where(eq(schema.users.id, USER));

    const response = await POST(purchase({ planSlug: SLUG, requestId }));

    expect(response.status).toBe(402);
    expect(await ordersFor(requestId)).toHaveLength(0);
    expect(await ledgerCount()).toBe(0);
    // The fresh balance is checked before calling a supplier.
    expect(mocks.fulfillPlan).not.toHaveBeenCalled();
    expect(mocks.cancelUpstream).not.toHaveBeenCalled();
  });

  it("rejects a second order reusing another attempt's key at the database level", async () => {
    // Belt and braces: even if the application check is ever bypassed, the unique
    // (user_id, request_id) index must make a duplicate insert impossible.
    const requestId = crypto.randomUUID();
    await database.insert(schema.orders).values({
      reference: "DUP-1", userId: USER, requestId, service: "numbers", productSlug: SLUG,
      productName: "Test", planLabel: "Single", region: "Nigeria", duration: "Single",
      amount: 1000, status: "active", provider: "fleexa",
    });
    await expect(database.insert(schema.orders).values({
      reference: "DUP-2", userId: USER, requestId, service: "numbers", productSlug: SLUG,
      productName: "Test", planLabel: "Single", region: "Nigeria", duration: "Single",
      amount: 1000, status: "active", provider: "fleexa",
    })).rejects.toThrow();
  });

  it("claims generic purchases before spending and holds an ambiguous outcome for review", async () => {
    const requestId = crypto.randomUUID();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onOtpAttempt: () => Promise<void> }) => {
      const [claim] = await ordersFor(requestId);
      expect(claim.status).toBe("review");
      await options.onOtpAttempt();
      throw new Error("provider response lost");
    });
    const first = await POST(purchase({ planSlug: SLUG, requestId }));
    expect(first.status).toBe(202);
    expect(await first.json()).toMatchObject({ ok: true, pending: true, order: { status: "review" }, message: expect.stringMatching(/do not submit/i) });
    expect((await POST(purchase({ planSlug: SLUG, requestId }))).status).toBe(200);
    expect(mocks.fulfillPlan).toHaveBeenCalledOnce();
    expect(await ledgerCount()).toBe(0);
  });

  it("blocks a provider attempt if suspension won after request authentication", async () => {
    const requestId = crypto.randomUUID();
    const providerBuy = vi.fn();
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onOtpAttempt: () => Promise<void> }) => {
      await database.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, USER));
      await options.onOtpAttempt();
      providerBuy();
    });
    const response = await POST(purchase({ planSlug: SLUG, requestId }));
    expect(response.status).toBe(503);
    expect(providerBuy).not.toHaveBeenCalled();
    expect((await ordersFor(requestId))[0].status).toBe("cancelled");
    expect(await ledgerCount()).toBe(0);
  });

  it("replays the claim while a generic paid call is in flight", async () => {
    const requestId = crypto.randomUUID();
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    mocks.fulfillPlan.mockImplementationOnce(async (_plan: unknown, options: { onOtpAttempt: () => Promise<void> }) => {
      await options.onOtpAttempt();
      started();
      await waiting;
      throw new Error("lost response");
    });
    const first = POST(purchase({ planSlug: SLUG, requestId }));
    await entered;
    const replay = await POST(purchase({ planSlug: SLUG, requestId }));
    expect((await replay.json())).toMatchObject({ pending: true, order: { status: "review" } });
    release();
    expect((await first).status).toBe(202);
    expect(mocks.fulfillPlan).toHaveBeenCalledOnce();
    expect(await ledgerCount()).toBe(0);
  });

  it("cancels a claim if fulfilment fails before any provider call", async () => {
    mocks.fulfillPlan.mockRejectedValue(new Error("preflight failed"));
    const requestId = crypto.randomUUID();
    const response = await POST(purchase({ planSlug: SLUG, requestId }));
    expect(response.status).toBe(503);
    expect((await ordersFor(requestId))[0].status).toBe("cancelled");
    expect(await walletBalance()).toBe(500_000);
    expect(mocks.cancelUpstream).not.toHaveBeenCalled();
  });

});
