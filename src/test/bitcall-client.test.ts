import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ limit: vi.fn(), catalogLimit: vi.fn() }));
vi.mock("@/lib/platform/rate-limit", () => ({ createRateLimiter: (config: { maxRequests: number }) => config.maxRequests === 12 ? runtime.catalogLimit : runtime.limit }));

import {
  BitcallError,
  OTP_ACTIVATION_STATUSES,
  bitcallKeyEnvironment,
  buyBitcallEsimPlan,
  buyBitcallOtpActivation,
  cancelBitcallOtpActivation,
  classifyRetry,
  findBitcallOtpService,
  getBitcallBalance,
  getBitcallEsimPlan,
  getBitcallEsimOrder,
  getBitcallEsimProfile,
  getBitcallOtpActivation,
  getBitcallOtpOffer,
  isAmbiguousBitcallOutcome,
  isBitcallConfigured,
  listBitcallEsimCountries,
  listBitcallEsimOrders,
  listBitcallEsimPlans,
  ESIM_PLAN_MAX_PAGES,
  listBitcallEsimProfiles,
  listBitcallOtpActivations,
  listBitcallOtpCountries,
  listBitcallOtpCountryEntries,
  listBitcallOtpPools,
  listBitcallOtpServices,
  otpCountrySegmentFromId,
  otpServiceLabelFromId,
  reactivateBitcallOtpActivation,
} from "@/lib/providers/bitcall";

const KEY_ID = "ak_test_1a2b3c";
const SECRET = "a1".repeat(64); // 128 hex characters
const SECRET_LIVE = "b2".repeat(64);

function json(payload: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json", ...headers } });
}

/** A plan row the parser accepts, with nothing else needed for pagination. */
function esimRow(planId: string) {
  return { planId, name: `Plan ${planId}`, region: "Africa", countries: ["Nigeria"], dataMb: 1024, validityDays: 7, price: { amount: 4.5, currency: "USD" } };
}

function lastCall(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [URL, RequestInit];
  return { url, init, headers: init.headers as Record<string, string>, body: init.body as string | undefined };
}

beforeEach(() => {
  vi.stubEnv("BITCALL_KEY_ID", KEY_ID);
  vi.stubEnv("BITCALL_API_SECRET", SECRET);
  vi.stubEnv("BITCALL_API_URL", "");
  runtime.limit.mockResolvedValue({ allowed: true });
  runtime.catalogLimit.mockResolvedValue({ allowed: true });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("gateway configuration", () => {
  it("requires both halves of the credential", () => {
    expect(isBitcallConfigured()).toBe(true);
    vi.stubEnv("BITCALL_API_SECRET", "");
    expect(isBitcallConfigured()).toBe(false);
    vi.stubEnv("BITCALL_API_SECRET", SECRET);
    vi.stubEnv("BITCALL_KEY_ID", "   ");
    expect(isBitcallConfigured()).toBe(false);
  });

  it("refuses test and unknown gateway keys in production before any request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("VERCEL_ENV", "production");
    for (const id of ["ak_test_example", "unknown", "ak_live_"]) {
      vi.stubEnv("BITCALL_KEY_ID", id);
      expect(isBitcallConfigured()).toBe(false);
      const error = await listBitcallEsimPlans().catch((caught: unknown) => caught) as BitcallError;
      expect(error.code).toBe("INVALID_KEY_ENVIRONMENT");
    }
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("BITCALL_KEY_ID", "ak_live_example");
    expect(isBitcallConfigured()).toBe(true);
  });

  it("reports the key environment from the prefix instead of trusting a label", () => {
    expect(bitcallKeyEnvironment()).toBe("test");
    vi.stubEnv("BITCALL_KEY_ID", "ak_live_9z8y");
    expect(bitcallKeyEnvironment()).toBe("live");
    // Unrecognized is reported as unknown rather than assumed to be safe.
    vi.stubEnv("BITCALL_KEY_ID", "something-else");
    expect(bitcallKeyEnvironment()).toBe("unknown");
  });

  it("refuses a malformed secret before any request goes out", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    // A wrong secret is indistinguishable from a revoked key or a disallowed IP
    // once the gateway answers, so the shape is checked locally first.
    vi.stubEnv("BITCALL_API_SECRET", "too-short");
    expect(isBitcallConfigured()).toBe(false);
    const error = await listBitcallEsimPlans().catch((caught: unknown) => caught) as BitcallError;
    expect(error.code).toBe("MALFORMED_SECRET");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pins the hostname, because the secret is sent as a header on every request", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);

    for (const bad of [
      "https://evil.example/api",           // a different host would receive the secret
      "http://api.bitcall.io",              // not TLS
      "https://user:pass@api.bitcall.io",   // credentials in the URL
      "https://api.bitcall.io/x?a=1",
      "https://api.bitcall.io/x#f",
    ]) {
      vi.stubEnv("BITCALL_API_URL", bad);
      const error = await listBitcallEsimPlans().catch((caught: unknown) => caught) as BitcallError;
      expect(error.code, bad).toBe("INVALID_BASE_URL");
    }
    expect(fetchMock).not.toHaveBeenCalled();

    // A path-only override on the pinned host is allowed.
    vi.stubEnv("BITCALL_API_URL", "https://api.bitcall.io");
    await listBitcallEsimPlans();
    expect(lastCall(fetchMock).url.origin).toBe("https://api.bitcall.io");
  });
});

describe("published service ids", () => {
  it("reads the destination segment without rebuilding the id", () => {
    // The id is opaque by contract — it goes back to the gateway exactly as the
    // catalogue published it. Reading the segment is only ever for attribution.
    expect(otpCountrySegmentFromId("BRAVO-NG_1-whatsapp")).toBe("NG_1");
    expect(otpCountrySegmentFromId("BRAVO-US-gmx")).toBe("US");
    expect(otpCountrySegmentFromId("BRAVO-GH_1-gmail")).toBe("GH_1");
    // Nothing to read: no separators, too few segments, or an empty id.
    expect(otpCountrySegmentFromId("opaque")).toBeNull();
    expect(otpCountrySegmentFromId("A-B")).toBeNull();
    expect(otpCountrySegmentFromId("")).toBeNull();
  });
});

describe("gateway transport", () => {
  it("sends both credential headers and refuses to follow a redirect", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await listBitcallEsimCountries();

    const { url, init, headers } = lastCall(fetchMock);
    expect(url.pathname).toBe("/v1/esim/countries");
    expect(headers["x-key-id"]).toBe(KEY_ID);
    expect(headers["x-api-secret"]).toBe(SECRET);
    expect(init.redirect).toBe("error");
    expect(init.cache).toBe("no-store");
    // The credential belongs in headers, never in a URL that reaches a log.
    expect(url.toString()).not.toContain(SECRET);
    expect(url.toString()).not.toContain(KEY_ID);
  });

  it("keeps the eSIM catalogue cap fail-closed when its counter fails or is exhausted", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    runtime.catalogLimit.mockResolvedValueOnce({ allowed: false, unavailable: true }).mockResolvedValueOnce({ allowed: false });
    await expect(listBitcallEsimPlans()).rejects.toMatchObject({ code: "RATE_LIMIT_UNAVAILABLE" });
    const local = await listBitcallEsimPlans().catch((caught: unknown) => caught) as BitcallError;
    expect(local).toMatchObject({ status: 429, code: "LOCAL_RATE_BUDGET" });
    expect(isAmbiguousBitcallOutcome(local)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not impose a shared 30-per-minute budget on Bitcall reads or purchases", async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL) => {
      if (url.pathname === "/v1/balance") return json({ data: { balance: 10, currency: "EUR" } });
      if (url.pathname === "/v1/otp/services") return json({ data: [], meta: { page: 1, hasNext: false } });
      return json({ data: { orderId: "ord_1", status: "pending" } }, 202);
    });
    vi.stubGlobal("fetch", fetchMock);
    runtime.limit.mockResolvedValue({ allowed: false });
    for (let i = 0; i < 35; i++) await getBitcallBalance();
    await listBitcallOtpServices();
    await buyBitcallEsimPlan("pln_abc123");
    expect(fetchMock).toHaveBeenCalledTimes(37);
    expect(runtime.limit).not.toHaveBeenCalled();
    expect(runtime.catalogLimit).not.toHaveBeenCalled();
  });

  it("charges the catalogue cap once for a whole walk, not once per page", async () => {
    // A walk is one logical read that needs up to five gateway calls. Charging
    // every page made one walk cost five of twelve tokens, so two readers in the
    // same minute refused the walk itself and the storefront quietly listed the
    // first pages as if that were the whole catalogue.
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ data: [esimRow("pln_one")], meta: { page: 1, hasNext: true } }))
      .mockResolvedValueOnce(json({ data: [esimRow("pln_two")], meta: { page: 2, hasNext: false } }));
    vi.stubGlobal("fetch", fetchMock);

    const read = await listBitcallEsimPlans();

    expect(read.partial).toBe(false);
    expect(read.partialReason).toBeNull();
    expect(read.plans.map((entry) => entry.planId)).toEqual(["pln_one", "pln_two"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(runtime.catalogLimit).toHaveBeenCalledTimes(1);
    expect(runtime.limit).not.toHaveBeenCalled();
  });

  it("reports reaching the page cap as a cap, not as a failure", async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL) => json({
      data: [esimRow(`pln_page_${url.searchParams.get("page")}`)],
      meta: { page: Number(url.searchParams.get("page")), hasNext: true },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const read = await listBitcallEsimPlans();

    expect(read.partial).toBe(true);
    expect(read.partialReason).toBe("page-cap");
    expect(read.plans).toHaveLength(ESIM_PLAN_MAX_PAGES);
    expect(runtime.catalogLimit).toHaveBeenCalledTimes(1);
  });

  it("keeps the eSIM browsing cap separate from purchases", async () => {
    runtime.catalogLimit.mockResolvedValue({ allowed: false });
    const fetchMock = vi.fn().mockImplementation(() => json({ data: { orderId: "ord_1", status: "pending" } }, 202));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listBitcallEsimPlans()).rejects.toMatchObject({ code: "LOCAL_RATE_BUDGET" });
    expect(runtime.limit).not.toHaveBeenCalled();
    await expect(getBitcallEsimPlan("pln_abc123", { browse: true })).rejects.toMatchObject({ code: "LOCAL_RATE_BUDGET" });
    expect(runtime.limit).not.toHaveBeenCalled();
    await buyBitcallEsimPlan("pln_abc123");
    expect(runtime.limit).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("branches on the gateway's code, keeps requestId and fields, and drops its prose", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      error: {
        code: "VALIDATION_ERROR",
        message: "The request is not valid. See `fields` for what to correct.",
        requestId: "9f1c7b2e-4a83",
        fields: ["body.planId", "query.pageSize"],
      },
    }, 400, { "x-request-id": "9f1c7b2e-4a83" })));

    const error = await listBitcallEsimPlans().catch((caught: unknown) => caught) as BitcallError;
    expect(error).toBeInstanceOf(BitcallError);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.status).toBe(400);
    expect(error.requestId).toBe("9f1c7b2e-4a83");
    expect(error.fields).toEqual(["body.planId", "query.pageSize"]);
    // Their message is prose they may rewrite, and it is not ours to show anyone.
    expect(error.message).not.toContain("See `fields`");
    expect(classifyRetry(error.code)).toBe("do_not_retry");
  });

  it("captures Retry-After on a 429", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() =>
      json({ error: { code: "RATE_LIMITED", message: "slow down", requestId: "r1" } }, 429, { "Retry-After": "17" })));
    const error = await listBitcallEsimPlans().catch((caught: unknown) => caught) as BitcallError;
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.retryAfterSeconds).toBe(17);
    expect(classifyRetry("RATE_LIMITED")).toBe("retry_after_acting");
  });

  it("keeps a 429 cooldown even when a proxy returns a non-JSON body", async () => {
    const retryAt = new Date(Date.now() + 60_000).toUTCString();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("too many requests", {
      status: 429, headers: { "Retry-After": retryAt },
    })));
    const error = await listBitcallOtpServices().catch((caught: unknown) => caught) as BitcallError;
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBeGreaterThanOrEqual(59);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("surfaces a Bitcall 429 on a purchase without automatically retrying it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ error: { code: "RATE_LIMITED" } }, 429, { "Retry-After": "17" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(buyBitcallEsimPlan("pln_abc123")).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429, retryAfterSeconds: 17 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats a body that is not JSON as a contract failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Response("<html>gateway</html>", { status: 200 })));
    await expect(listBitcallEsimPlans()).rejects.toMatchObject({ status: 502, code: "SERVICE_RESPONSE_INVALID" });
  });

  it("classifies every documented code the way the gateway says to", () => {
    expect(classifyRetry("NOT_FOUND")).toBe("do_not_retry");
    expect(classifyRetry("CONFLICT")).toBe("do_not_retry");
    expect(classifyRetry("INVALID_API_KEY")).toBe("do_not_retry");
    expect(classifyRetry("AUTHENTICATION_REQUIRED")).toBe("do_not_retry");
    expect(classifyRetry("REACTIVATION_UNAVAILABLE")).toBe("do_not_retry");
    expect(classifyRetry("INSUFFICIENT_BALANCE")).toBe("retry_after_acting");
    expect(classifyRetry("CANCELLATION_NOT_AVAILABLE_YET")).toBe("retry_after_acting");
    expect(classifyRetry("SERVICE_UNAVAILABLE")).toBe("retry_with_backoff");
    expect(classifyRetry("PRODUCT_UNAVAILABLE")).toBe("retry_with_backoff");
    expect(classifyRetry("INTERNAL_ERROR")).toBe("retry_with_backoff");
    expect(classifyRetry("SERVICE_RESPONSE_INVALID")).toBe("retry_with_backoff");
    // An unrecognized code is unknown, never silently treated as safe to retry.
    expect(classifyRetry("SOMETHING_NEW")).toBe("unknown");
    expect(classifyRetry(null)).toBe("unknown");
  });
});

describe("account balance", () => {
  it.each([0, 12])("does not adjust available funds for %s held", async reserved => {
    const send = vi.fn(async () => json({ balance: 42.5, currency: "EUR", reserved }));
    vi.stubGlobal("fetch", send);
    expect(await getBitcallBalance()).toEqual({ balance: 42.5, currency: "EUR", reserved });
    expect(send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ cache: "no-store" }));
  });
  it("reads the balance every product is charged against, from the envelope or bare", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: { balance: "177.69", currency: "eur" } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getBitcallBalance()).toEqual({ reserved: null, balance: 177.69, currency: "EUR" });
    expect(lastCall(fetchMock).url.pathname).toBe("/v1/balance");

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ balance: 12.5, currency: "USD" })));
    expect(await getBitcallBalance()).toEqual({ reserved: null, balance: 12.5, currency: "USD" });
  });

  it("reports an unusable currency as unknown rather than assuming one", async () => {
    // Which currency the gateway bills in decides whether a returned price needs
    // conversion, so a value that is not an ISO code must not be guessed at.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: { balance: 10, currency: "EURO" } })));
    expect(await getBitcallBalance()).toEqual({ reserved: null, balance: 10, currency: null });

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: {} })));
    expect(await getBitcallBalance()).toEqual({ reserved: null, balance: null, currency: null });
  });

  it("surfaces an insufficient balance as the gateway's own code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() =>
      json({ error: { code: "INSUFFICIENT_BALANCE", message: "Your account balance is too low.", requestId: "r2" } }, 409)));
    const error = await getBitcallBalance().catch((caught: unknown) => caught) as BitcallError;
    expect(error).toMatchObject({ code: "INSUFFICIENT_BALANCE", status: 409 });
    // Retryable only after acting: topping up. Never blind.
    expect(classifyRetry(error.code)).toBe("retry_after_acting");
  });
});

describe("eSIM catalog", () => {
  it("reads plans from the data envelope or a bare array, dropping any without a pln_ reference", async () => {
    const rows = {
      data: [
        { planId: "pln_abc123", name: "Nigeria Lite", region: "Africa", countries: ["Nigeria", "Ghana"], allowance: 1, allowanceUnit: "GB", validity: 7, validityUnit: "days", price: "4.50", currency: "usd" },
        { id: "pln_def456", name: "Global 5GB", region: "Global", countries: [], allowance: 5, validity: 30, price: 12, currency: "EUR" },
        // A bare 24-hex database id is refused by the gateway, so it cannot be listed.
        { planId: "9OOXVUPmNmI_MPiVZuWLcO7Q", name: "No prefix" },
        { name: "No identifier at all" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json(rows)));
    const { plans } = await listBitcallEsimPlans();
    expect(plans).toHaveLength(2);
    expect(plans[0]).toMatchObject({
      planId: "pln_abc123", name: "Nigeria Lite", region: "Africa",
      countries: ["Nigeria", "Ghana"], allowance: 1, allowanceUnit: "GB",
      validity: 7, validityUnit: "days", price: 4.5, currency: "USD",
    });
    // A price is surfaced exactly as returned: whether it is our cost or a
    // suggested retail figure is not decided, so nothing is converted or marked up.
    expect(plans[1]).toMatchObject({ planId: "pln_def456", price: 12, currency: "EUR", countries: [] });

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json([rows.data[0]])));
    expect((await listBitcallEsimPlans()).plans).toHaveLength(1);
  });

  it("parses the documented money object, megabytes, unlimited flag and validity", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [
      { planId: "pln_tunisia", name: "1 GB - 7 days", countries: ["TN"], dataMb: 1024, unlimitedData: false, validityDays: 7, price: { amount: 0.87, currency: "eur" }, capabilities: { voice: false, sms: false } },
      { planId: "pln_uk", dataMb: 1, validityDays: 5, price: { amount: 0.74, currency: "EUR" } },
      { planId: "pln_unlimited", unlimitedData: true, price: { amount: 5, currency: "USD" } },
      // Never borrow a top-level USD currency for an incomplete EUR money object.
      { planId: "pln_ambiguous", price: { amount: 9 }, currency: "USD", dataMb: 1536 },
    ], meta: { page: 1, hasNext: false } })));
    const result = await listBitcallEsimPlans();
    expect(result.partial).toBe(false);
    expect(result.plans[0]).toMatchObject({ allowance: 1, allowanceUnit: "GB", validity: 7, validityUnit: "days", price: 0.87, currency: "EUR", unlimitedData: false });
    expect(result.plans[1]).toMatchObject({ allowance: 1, allowanceUnit: "MB", validity: 5, price: 0.74, currency: "EUR" });
    expect(result.plans[2]).toMatchObject({ unlimitedData: true, price: 5, currency: "USD" });
    expect(result.plans[3]).toMatchObject({ allowance: 1536, allowanceUnit: "MB", price: 9, currency: null });
  });

  it("fetches successive documented pages, deduplicates and reports completeness", async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL) => {
      const page = Number(url.searchParams.get("page"));
      return json(page === 1
        ? { data: [{ planId: "pln_a" }, { planId: "pln_b" }], meta: { page: 1, hasNext: true } }
        : { data: [{ planId: "pln_b" }, { planId: "pln_c" }], meta: { page: 2, hasNext: false } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await listBitcallEsimPlans({ region: "Europe" });
    expect(result.plans.map((plan) => plan.planId)).toEqual(["pln_a", "pln_b", "pln_c"]);
    expect(result).toMatchObject({ returned: 4, unreadable: 0, partial: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url] of fetchMock.mock.calls as [URL][]) {
      expect(url.searchParams.get("pageSize")).toBe("200");
      expect(url.searchParams.get("sort")).toBe("price_asc");
      expect(url.searchParams.get("region")).toBe("Europe");
    }
  });

  it("keeps earlier pages when a later read fails and marks the result partial", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ data: [{ planId: "pln_a" }], meta: { page: 1, hasNext: true } }))
      .mockResolvedValueOnce(json({ error: { code: "RATE_LIMITED" } }, 429));
    vi.stubGlobal("fetch", fetchMock);
    expect(await listBitcallEsimPlans()).toMatchObject({ plans: [{ planId: "pln_a" }], partial: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bounds pagination and reports missing, repeated or malformed metadata", async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL) => {
      const page = Number(url.searchParams.get("page"));
      return json({ data: [{ planId: `pln_${page}` }], meta: { page, hasNext: true } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await listBitcallEsimPlans();
    expect(result.plans).toHaveLength(5);
    expect(result.partial).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [{ planId: "pln_same" }], meta: { hasNext: true } })));
    expect((await listBitcallEsimPlans()).partial).toBe(true);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [{ planId: "pln_one" }] })));
    expect((await listBitcallEsimPlans()).partial).toBe(true);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ unexpected: [] })));
    await expect(listBitcallEsimPlans()).rejects.toMatchObject({ code: "SERVICE_RESPONSE_INVALID" });
  });

  it("rechecks a single documented plan and refuses a mismatched identity", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: {
      planId: "pln_single", dataMb: 1024, validityDays: 7, price: { amount: 1.5, currency: "EUR" },
    } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getBitcallEsimPlan("pln_single")).toMatchObject({ planId: "pln_single", price: 1.5, currency: "EUR", allowance: 1, allowanceUnit: "GB" });
    expect(lastCall(fetchMock).url.pathname).toBe("/v1/esim/plans/pln_single");
    expect(await getBitcallEsimPlan("pln_other")).toBeNull();
  });

  it("preserves explicit number, calling and SMS flags without guessing unknown values", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: [
        { planId: "pln_yes", includesPhoneNumber: true, capabilities: { voice: false, sms: true } },
        { planId: "pln_no", includesPhoneNumber: false, capabilities: { voice: true, sms: false } },
        { planId: "pln_null", includesPhoneNumber: null, capabilities: { voice: null, sms: null } },
        { planId: "pln_missing" },
        // Strings and numbers are not the booleans the documented catalog uses.
        { planId: "pln_malformed", includesPhoneNumber: "true", capabilities: { voice: "false", sms: 1 } },
      ],
    })));
    const { plans } = await listBitcallEsimPlans();
    expect(plans.map(({ includesPhoneNumber, supportsVoice, supportsSms }) => ({ includesPhoneNumber, supportsVoice, supportsSms }))).toEqual([
      { includesPhoneNumber: true, supportsVoice: false, supportsSms: true },
      { includesPhoneNumber: false, supportsVoice: true, supportsSms: false },
      { includesPhoneNumber: null, supportsVoice: null, supportsSms: null },
      { includesPhoneNumber: null, supportsVoice: null, supportsSms: null },
      { includesPhoneNumber: null, supportsVoice: null, supportsSms: null },
    ]);
  });

  it("does not substitute an unrelated amount for a malformed explicit price", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [
      { planId: "pln_invalid_array", price: [], amount: 5, currency: "USD" },
      { planId: "pln_invalid_string", price: "broken", amount: 6, currency: "EUR" },
    ] })));
    const { plans } = await listBitcallEsimPlans();
    expect(plans.map(({ price, currency }) => ({ price, currency }))).toEqual([
      { price: null, currency: null }, { price: null, currency: null },
    ]);
  });

  it("reads coverage from a scalar country field, which is how most single-destination plans state it", async () => {
    // The bug this closes: coverage was read from array fields only, so a plan
    // that names one country in `country` (or `countryCode`, or a comma-separated
    // `coverage`) parsed to no coverage at all -- and a plan with no coverage is
    // listed under no destination. The catalogue looked short for every country.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: [
        { planId: "pln_single", name: "Nigeria 1GB", country: "NG", price: 4, currency: "USD" },
        { planId: "pln_code", name: "Ghana 2GB", countries: [], countryCode: "GH", price: 5, currency: "USD" },
        { planId: "pln_list", name: "West Africa", coverage: "NG, GH | SN", price: 9, currency: "USD" },
        { planId: "pln_array", name: "Two countries", countries: ["Kenya", "Tanzania"], price: 7, currency: "USD" },
        { planId: "pln_none", name: "Global-ish", price: 12, currency: "USD" },
      ],
    })));
    const { plans } = await listBitcallEsimPlans();
    const byId = new Map(plans.map((plan) => [plan.planId, plan.countries]));
    expect(byId.get("pln_single")).toEqual(["NG"]);
    expect(byId.get("pln_code")).toEqual(["GH"]);
    expect(byId.get("pln_list")).toEqual(["NG", "GH", "SN"]);
    expect(byId.get("pln_array")).toEqual(["Kenya", "Tanzania"]);
    // Nothing is invented for a plan that names no country.
    expect(byId.get("pln_none")).toEqual([]);
  });

  it("prefers the array when the catalog sends both shapes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: [{ planId: "pln_both", name: "Both", countries: ["Nigeria"], country: "GH", price: 4, currency: "USD" }],
    })));
    const { plans: [plan] } = await listBitcallEsimPlans();
    expect(plan.countries).toEqual(["Nigeria"]);
  });

  it("passes a region filter through as a query parameter", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await listBitcallEsimPlans({ region: "Europe" });
    expect(lastCall(fetchMock).url.searchParams.get("region")).toBe("Europe");
  });

  it("deduplicates a repeated plan reference", async () => {
    const row = { planId: "pln_same", name: "Repeated" };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [row, row] })));
    expect((await listBitcallEsimPlans()).plans).toHaveLength(1);
  });
});

describe("eSIM ordering", () => {
  it("refuses a non-catalog plan reference before spending anything", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: { orderId: "ord_1", status: "pending" } }, 202));
    vi.stubGlobal("fetch", fetchMock);

    for (const bad of ["9OOXVUPmNmI_MPiVZuWLcO7Q", "", "  ", "pln_" + "x".repeat(200), "pln_", "pln_bad/ref"]) {
      await expect(buyBitcallEsimPlan(bad), bad).rejects.toMatchObject({ code: "VALIDATION_ERROR", fields: ["body.planId"] });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends planId as the only body field and reads the 202 order back", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: { orderId: "ord_1", status: "pending", esims: [] } }, 202));
    vi.stubGlobal("fetch", fetchMock);

    const order = await buyBitcallEsimPlan("pln_abc123");
    expect(order).toMatchObject({ orderId: "ord_1", status: "pending", iccids: [] });

    const { init, body } = lastCall(fetchMock);
    expect(init.method).toBe("POST");
    // A stray property is rejected by the gateway, so nothing extra is sent.
    expect(JSON.parse(body!)).toEqual({ planId: "pln_abc123" });
  });

  it("reads delivered ICCIDs from an order and reports an unrecognised status as unknown", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: { orderId: "ord_2", status: "delivered", esims: [{ iccid: "8901234567890123456" }, { iccid: "8901234567890123457" }] },
    })));
    expect(await getBitcallEsimOrder("ord_2")).toMatchObject({
      status: "delivered", iccids: ["8901234567890123456", "8901234567890123457"],
    });

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: { orderId: "ord_3", status: "shipping" } })));
    expect((await getBitcallEsimOrder("ord_3")).status).toBe("unknown");

    for (const status of ["pending", "processing", "partially_delivered", "failed", "refund_pending", "refunded", "cancelled", "requires_review"]) {
      vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: { orderId: "o", status } })));
      expect((await getBitcallEsimOrder("o")).status, status).toBe(status);
    }
  });

  it("refuses a status filter the list endpoint does not accept, rather than reading an empty list as none", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);

    for (const rejected of ["partially_delivered", "failed", "cancelled", "requires_review", "nonsense"]) {
      await expect(listBitcallEsimOrders(rejected), rejected).rejects.toMatchObject({ code: "VALIDATION_ERROR", fields: ["query.status"] });
    }
    expect(fetchMock).not.toHaveBeenCalled();

    for (const accepted of ["pending", "processing", "delivered", "refund_pending", "refunded"]) {
      await listBitcallEsimOrders(accepted);
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("reads the activation material from a profile addressed by ICCID", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: { status: "installed", activationCode: "LPA:1$smdp.example$MATCHING-ID", appleInstallUrl: "https://apple.example/install" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const profile = await getBitcallEsimProfile("8901234567890123456");
    expect(profile).toMatchObject({ iccid: "8901234567890123456", status: "installed" });
    expect(profile.activationCode).toBe("LPA:1$smdp.example$MATCHING-ID");
    expect(profile.appleInstallUrl).toBe("https://apple.example/install");

    const { url } = lastCall(fetchMock);
    expect(url.pathname).toBe("/v1/esim/profiles/8901234567890123456");

    await expect(getBitcallEsimProfile("")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(getBitcallEsimProfile("x".repeat(41))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("lists every profile held, so a lost activation code is recoverable without re-buying", async () => {
    // Their docs: "A client that lost one can read it again from the profile."
    // Without this the only route back is via the order that produced it, and
    // re-buying would charge again for something already owned.
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: [
        { iccid: "8901000000000000001", status: "installed", activationCode: "LPA:1$a$ONE" },
        { iccid: "8901000000000000002", status: "available", activationCode: "LPA:1$b$TWO" },
      ],
    }));
    vi.stubGlobal("fetch", fetchMock);
    const profiles = await listBitcallEsimProfiles();
    expect(profiles).toHaveLength(2);
    expect(profiles[0]).toMatchObject({ iccid: "8901000000000000001", status: "installed" });
    expect(profiles[1].activationCode).toBe("LPA:1$b$TWO");
    expect(lastCall(fetchMock).url.pathname).toBe("/v1/esim/profiles");
  });

  it("drops rows with no ICCID and de-duplicates, because such a row cannot be re-read", async () => {
    // A profile is addressed by its ICCID. A row without one cannot be matched to
    // an order or fetched again, so surfacing it would offer a dead end.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: [
        { iccid: "8901000000000000001", activationCode: "LPA:1$a$ONE" },
        { iccid: "8901000000000000001", activationCode: "LPA:1$a$ONE" },
        { status: "installed", activationCode: "LPA:1$c$ORPHAN" },
      ],
    })));
    const profiles = await listBitcallEsimProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0].iccid).toBe("8901000000000000001");
  });

  it("accepts a bare array as well as the documented envelope", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json([{ iccid: "8901000000000000009" }])));
    expect(await listBitcallEsimProfiles()).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* Ambiguity: "may I retry" and "did it already happen" are different    */
/* ------------------------------------------------------------------ */

function bitcallError(code: string, status = 409) {
  return new BitcallError("x", status, code);
}

describe("outcome ambiguity on calls that spend money", () => {
  it("treats refusals the gateway states were not charged as unambiguous", async () => {
    // Their docs are explicit for the ones that spend: INSUFFICIENT_BALANCE means
    // "Nothing was charged, so no number was rented". Safe to do something else.
    for (const code of [
      "INSUFFICIENT_BALANCE", "PRODUCT_UNAVAILABLE", "VALIDATION_ERROR", "NOT_FOUND",
      "CONFLICT", "INVALID_API_KEY", "AUTHENTICATION_REQUIRED",
      "REACTIVATION_UNAVAILABLE", "CANCELLATION_NOT_AVAILABLE_YET", "RATE_LIMITED",
      "NO_KEY_ID", "NO_API_SECRET", "MALFORMED_SECRET", "INVALID_BASE_URL", "LOCAL_RATE_BUDGET",
    ]) {
      expect(isAmbiguousBitcallOutcome(bitcallError(code)), code).toBe(false);
    }
  });

  it("treats an unread outcome as ambiguous, including a non-Bitcall throw", async () => {
    for (const code of ["UPSTREAM_UNREACHABLE", "SERVICE_RESPONSE_INVALID", "INTERNAL_ERROR", "SERVICE_UNAVAILABLE", "SOMETHING_NEW", "RATE_LIMIT_UNAVAILABLE"]) {
      expect(isAmbiguousBitcallOutcome(bitcallError(code, 502)), code).toBe(true);
    }
    // An unexpected throw is precisely the case where what happened is unknown.
    expect(isAmbiguousBitcallOutcome(new TypeError("boom"))).toBe(true);
    expect(isAmbiguousBitcallOutcome(undefined)).toBe(true);
  });

  it("disagrees with classifyRetry, which is the point", async () => {
    // Both are retry_with_backoff, but only one leaves the outcome unknown. Reading
    // the retry class as a licence to resend a purchase would rent two numbers.
    expect(classifyRetry("SERVICE_UNAVAILABLE")).toBe("retry_with_backoff");
    expect(isAmbiguousBitcallOutcome(bitcallError("SERVICE_UNAVAILABLE", 503))).toBe(true);

    expect(classifyRetry("PRODUCT_UNAVAILABLE")).toBe("retry_with_backoff");
    expect(isAmbiguousBitcallOutcome(bitcallError("PRODUCT_UNAVAILABLE"))).toBe(false);

    // And a definitive refusal is still not something to hammer.
    expect(classifyRetry("INSUFFICIENT_BALANCE")).toBe("retry_after_acting");
    expect(isAmbiguousBitcallOutcome(bitcallError("INSUFFICIENT_BALANCE"))).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* OTP                                                                  */
/* ------------------------------------------------------------------ */

const POOLED = {
  data: [{
    name: "WhatsApp",
    slug: "whatsapp",
    country_code: "US_1",
    pools: [
      { serviceId: "CHARLIE-US-whatsapp", price: 0.42, availableCount: 12, successRate: 87 },
      { serviceId: "ALPHA-US-whatsapp", price: 0.31, availableCount: 0, successRate: 64 },
    ],
  }],
};

describe("OTP catalog", () => {
  it("reads one offer per pool, keeping the success rate and stock it is routed on", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json(POOLED));
    vi.stubGlobal("fetch", fetchMock);
    const services = await listBitcallOtpServices({ q: "whatsapp" });
    expect(services).toHaveLength(1);
    expect(services[0]).toMatchObject({ name: "WhatsApp", slug: "whatsapp", countryCode: "US_1" });
    expect(services[0].offers).toHaveLength(2);
    // Surfaced raw: their example reads as a percentage but the scale is not
    // documented, and normalising a guess would invert any routing built on it.
    expect(services[0].offers[0]).toEqual({
      serviceId: "CHARLIE-US-whatsapp", price: 0.42, currency: null, availableCount: 12, successRate: 87,
    });
    const { url } = lastCall(fetchMock);
    expect(url.pathname).toBe("/v1/otp/services");
    expect(url.searchParams.get("q")).toBe("whatsapp");
    // A global name search does not specify the optional country filter.
    expect(url.searchParams.get("country_code")).toBeNull();
    expect(url.searchParams.get("pageSize")).toBe("200");
  });

  it("reads the documented money object, so a euro offer is priced instead of unknown", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: [{
        name: "WhatsApp",
        slug: "whatsapp",
        pools: [{ serviceId: "CHARLIE-US-whatsapp", price: { amount: 0.42, currency: "EUR" }, availableCount: 12 }],
      }],
    })));
    const services = await listBitcallOtpServices();
    // `price` is an object in every documented response; reading it as a number
    // returned null for both the amount and the currency, which priced a full
    // catalogue as unknown and therefore unsellable.
    expect(services[0].offers[0]).toMatchObject({ price: 0.42, currency: "EUR" });
  });

  it("attributes pooled offers to a country from the country catalogue, the only place a destination is stated", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: [
        {
          countryCode: "NG_1",
          name: "Nigeria",
          serviceCount: 62,
          availableCount: 9,
          startingPrice: { amount: 0.4, currency: "EUR" },
          pools: [{ serviceId: "BRAVO-NG-whatsapp", price: { amount: 0.4, currency: "EUR" }, availableCount: 9 }],
        },
        { countryCode: "US_1", name: "United States (Virtual)", pools: [] },
      ],
      meta: { page: 1, pageSize: 200, hasNext: false },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const entries = await listBitcallOtpCountryEntries();
    expect(entries.map((entry) => entry.countryCode)).toEqual(["NG_1", "US_1"]);
    expect(entries[0].pools[0]).toMatchObject({ serviceId: "BRAVO-NG-whatsapp", price: 0.4, currency: "EUR", availableCount: 9 });
    expect(entries[0]).toMatchObject({ name: "Nigeria", startingPrice: 0.4, currency: "EUR" });
    const { url } = lastCall(fetchMock);
    expect(url.pathname).toBe("/v1/otp/countries");
    expect(url.searchParams.get("pageSize")).toBe("200");
  });

  it("labels a pooled offer from its documented service segment, for display only", () => {
    expect(otpServiceLabelFromId("DELTA-CO-instagram_/_threads")).toBe("instagram / threads");
    expect(otpServiceLabelFromId("ALPHA-46-adidas")).toBe("adidas");
    expect(otpServiceLabelFromId("no-separators")).toBeNull();
  });

  it("sends the documented country_code filter and preserves absent country fields", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: [{
        name: "WhatsApp", slug: "whatsapp", availableCount: 17299,
        pools: [{ serviceId: "CHARLIE-US-whatsapp", price: { amount: 2.03, currency: "USD" }, availableCount: 3321, successRate: 87 }],
      }],
    }));
    vi.stubGlobal("fetch", fetchMock);
    const services = await listBitcallOtpServices({ countryCode: "US_1" });
    expect(services).toHaveLength(1);
    // A filter is context, not an explicit country field supplied in the row.
    expect(services[0]).toMatchObject({ name: "WhatsApp", countryCode: null });
    expect(services[0].offers).toHaveLength(1);
    expect(lastCall(fetchMock).url.searchParams.get("country_code")).toBe("US_1");
    expect(lastCall(fetchMock).url.searchParams.has("countryCode")).toBe(false);
  });

  it("confirms the exact opaque offer using the documented flat detail response", async () => {
    const id = "DELTA-US-instagram_/_threads";
    const fetchMock = vi.fn().mockResolvedValue(json({ data: [{
      serviceId: id, name: "Instagram", country: { countryCode: "US_1", name: "United States" },
      price: { amount: 0.42, currency: "EUR" }, availableCount: 9,
    }], meta: { page: 1, total: 1, totalPages: 1, hasNext: false } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getBitcallOtpOffer(id)).toMatchObject({ serviceId: id, countryCode: "US_1", price: 0.42, currency: "EUR", availableCount: 9 });
    expect(lastCall(fetchMock).url.pathname).toBe(`/v1/otp/services/${encodeURIComponent(id)}`);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not call a mixed malformed service catalogue complete", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({
      data: [
        { name: "Empty", pools: [] },
        { name: "Unbuyable", pools: [{ price: 0.1 }] },
        { name: "Fine", pools: [{ serviceId: "A-B-fine", price: 0.1 }] },
      ],
    })));
    await expect(listBitcallOtpServices()).rejects.toMatchObject({ code: "SERVICE_RESPONSE_INVALID" });
  });

  it("accepts an explicitly empty pool list, but not a missing one", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({ data: [{ name: "Empty", pools: [] }] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listBitcallOtpServices()).resolves.toEqual([]);
    fetchMock.mockImplementation(() => json({ data: [{ name: "Missing pools" }] }));
    await expect(listBitcallOtpServices()).rejects.toMatchObject({ code: "SERVICE_RESPONSE_INVALID" });
  });

  it("treats a name that matches nothing as an empty result, not an error", async () => {
    // "No result is a result": a free-text name miss returns empty data with
    // meta.total 0 rather than a 404, so it must not surface as a failure.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [], meta: { total: 0 } })));
    await expect(findBitcallOtpService("nosuchservice")).resolves.toEqual([]);
    await expect(findBitcallOtpService("")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("reads countries and pools as opaque values", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: [{ country_code: "US_1" }, { country_code: "ng" }] })));
    expect(await listBitcallOtpCountries()).toEqual(["US_1", "NG"]);

    // A pool is a grouping of numbers, not something you rent directly: it exists
    // only to supply the `pool` filter on the catalog.
    const fetchMock = vi.fn().mockImplementation(() => json({ data: [{ pool: "ALPHA" }, { pool: "CHARLIE" }, { pool: "ALPHA" }] }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await listBitcallOtpPools()).toEqual(["ALPHA", "CHARLIE"]);
    expect(lastCall(fetchMock).url.pathname).toBe("/v1/otp/pools");
  });
});

describe("catalogue paging", () => {
  it("requests the pages after the first together, so a walk is one wait per round", async () => {
    const pending: Array<(response: Response) => void> = [];
    const requested: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: URL) => {
      requested.push(String(url.searchParams.get("page")));
      return new Promise<Response>((resolve) => pending.push(resolve));
    });
    vi.stubGlobal("fetch", fetchMock);

    const read = listBitcallEsimPlans();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending.shift()!(json({ data: [esimRow("pln_1")], meta: { page: 1, hasNext: true, totalPages: 3 } }));

    // Pages two and three are both in flight before either answers. Waiting for
    // each page in turn is what made first paint the sum of every round trip.
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending.shift()!(json({ data: [esimRow("pln_2")], meta: { page: 2, hasNext: true } }));
    pending.shift()!(json({ data: [esimRow("pln_3")], meta: { page: 3, hasNext: false } }));

    const result = await read;
    expect(requested).toEqual(["1", "2", "3"]);
    expect(result.plans.map((plan) => plan.planId)).toEqual(["pln_1", "pln_2", "pln_3"]);
    expect(result.partial).toBe(false);
  });

  it("stops at the page count the gateway states instead of requesting the cap", async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL) => {
      const page = Number(url.searchParams.get("page"));
      return json({
        data: [{
          name: `Service ${page}`,
          countryCode: "US_1",
          pools: [{ serviceId: `POOL-US_1-svc${page}`, price: { amount: 0.1, currency: "EUR" }, availableCount: 1 }],
        }],
        meta: { page, hasNext: page < 2, totalPages: 2 },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const services = await listBitcallOtpServices();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(services.map((service) => service.name)).toEqual(["Service 1", "Service 2"]);
  });

  it("walks beyond five OTP pages without silently shortening the catalogue", async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL) => {
      const page = Number(url.searchParams.get("page"));
      return json({ data: [{ name: `Service ${page}`, pools: [{ serviceId: `POOL-US_1-${page}`, price: 0.1 }] }],
        meta: { page, hasNext: page < 8, totalPages: 8 } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const services = await listBitcallOtpServices();
    expect(services.map((service) => service.name)).toEqual(Array.from({ length: 8 }, (_, i) => `Service ${i + 1}`));
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("rejects repeated pages instead of caching a shortened catalogue", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: URL) => json({
      data: [{ name: "Same", pools: [{ serviceId: "POOL-US_1-same" }] }],
      meta: { page: Number(url.searchParams.get("page")), hasNext: true },
    })));
    await expect(listBitcallOtpServices()).rejects.toMatchObject({ code: "CATALOGUE_INCOMPLETE" });
  });

  it("retains every published pool in a country entry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ data: [{ countryCode: "US_1", pools:
      Array.from({ length: 250 }, (_, i) => ({ serviceId: `POOL-US_1-${i}`, price: 0.1 }))
    }], meta: { page: 1, hasNext: false } })));
    expect((await listBitcallOtpCountryEntries())[0].pools).toHaveLength(250);
  });

  it("rejects an excessive or contradictory OTP page count without returning a partial list", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({
      data: [{ name: "One", pools: [{ serviceId: "offer-one" }] }],
      meta: { page: 1, totalPages: 51, hasNext: true },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listBitcallOtpServices({ countryCode: "US_1" })).rejects.toMatchObject({ code: "CATALOGUE_INCOMPLETE" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockImplementation((url: URL) => {
      const page = Number(url.searchParams.get("page"));
      return json({ data: [{ name: `Service ${page}`, pools: [{ serviceId: `offer-${page}` }] }],
        meta: { page, totalPages: page === 1 ? 2 : 3, hasNext: true } });
    });
    await expect(listBitcallOtpServices({ countryCode: "US_1" })).rejects.toMatchObject({ code: "CATALOGUE_INCOMPLETE" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("cancels an unfinished OTP page walk and does not request later pages", async () => {
    const pendingSignals: AbortSignal[] = [];
    const fetchMock = vi.fn().mockImplementation((url: URL, init: RequestInit) => {
      const page = Number(url.searchParams.get("page"));
      if (page === 1) return Promise.resolve(json({
        data: [{ name: "One", pools: [{ serviceId: "offer-one" }] }],
        meta: { page: 1, totalPages: 8, hasNext: true },
      }));
      const signal = init.signal!;
      pendingSignals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const read = listBitcallOtpServices({ countryCode: "US_1" }, { signal: controller.signal }).catch((error: unknown) => error);
    await vi.waitFor(() => expect(pendingSignals.length).toBeGreaterThan(0));
    const started = fetchMock.mock.calls.length;
    controller.abort();
    await expect(read).resolves.toMatchObject({ code: "UPSTREAM_UNREACHABLE" });
    expect(pendingSignals.every((signal) => signal.aborted)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(started);
    expect(fetchMock.mock.calls.every(([url]) => (url as URL).searchParams.get("country_code") === "US_1")).toBe(true);
  });

  it("aborts a stalled sibling page and preserves a 429 cooldown", async () => {
    let siblingSignal!: AbortSignal;
    const fetchMock = vi.fn().mockImplementation((url: URL, init: RequestInit) => {
      const page = Number(url.searchParams.get("page"));
      if (page === 1) return Promise.resolve(json({ data: [{ name: "One", pools: [{ serviceId: "offer-one" }] }],
        meta: { page: 1, totalPages: 3, hasNext: true } }));
      if (page === 2) return Promise.resolve(json({ error: { code: "RATE_LIMITED" } }, 429, { "Retry-After": "60" }));
      siblingSignal = init.signal!;
      return new Promise<Response>((_resolve, reject) => {
        siblingSignal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(listBitcallOtpServices({ countryCode: "US_1" })).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 60 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(siblingSignal.aborted).toBe(true);
  });

  it("refuses a walk whose later page failed rather than listing what it read", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({
        data: [{ name: "One", pools: [{ serviceId: "POOL-US_1-one", price: 0.1, availableCount: 1 }] }],
        meta: { page: 1, hasNext: true, totalPages: 2 },
      }))
      .mockResolvedValueOnce(json({ error: { code: "SERVICE_UNAVAILABLE", message: "try later", requestId: "r1" } }, 503));
    vi.stubGlobal("fetch", fetchMock);

    // The pages that answered are not the catalogue: a country read that listed
    // them as one would offer a fraction of the stock and call it the whole.
    await expect(listBitcallOtpServices()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
});

describe("OTP activations", () => {
  it("buys with the serviceId alone and never retries a call that charges", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: { activationId: "act_1", phoneNumber: "+15551234567", price: 0.42, status: "waiting", serviceId: "CHARLIE-US-whatsapp" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const activation = await buyBitcallOtpActivation("CHARLIE-US-whatsapp");
    expect(activation).toMatchObject({
      activationId: "act_1", phoneNumber: "+15551234567", price: 0.42, status: "waiting",
      serviceId: "CHARLIE-US-whatsapp", code: null,
    });
    expect(activation.actions).toEqual({ canResend: false, canReactivate: false });
    const { url, init, body } = lastCall(fetchMock);
    expect(url.pathname).toBe("/v1/otp/activations");
    expect(init.method).toBe("POST");
    // The serviceId is sent back exactly as the catalog gave it; nothing is assembled.
    expect(JSON.parse(body ?? "{}")).toEqual({ serviceId: "CHARLIE-US-whatsapp" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("flags a timed-out purchase as ambiguous, having sent it exactly once", async () => {
    // "If it times out or fails without a clear answer, do not resend it — read
    // your orders back to see whether one was created."
    const fetchMock = vi.fn().mockRejectedValue(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    vi.stubGlobal("fetch", fetchMock);
    const error = await buyBitcallOtpActivation("CHARLIE-US-whatsapp").catch((caught: unknown) => caught) as BitcallError;
    expect(error).toMatchObject({ code: "UPSTREAM_UNREACHABLE", status: 502 });
    expect(isAmbiguousBitcallOutcome(error)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("polls one rental by path, and a 404 stays a 404", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: { status: "received", code: "481920", actions: { canResend: true, canReactivate: false } },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const activation = await getBitcallOtpActivation("act_1");
    expect(activation).toMatchObject({ activationId: "act_1", status: "received", code: "481920" });
    expect(activation.actions.canResend).toBe(true);
    expect(lastCall(fetchMock).url.pathname).toBe("/v1/otp/activations/act_1");

    // Unknown — or not yours. Indistinguishable by design, so both must look the same.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() =>
      json({ error: { code: "NOT_FOUND", message: "No such order", requestId: "r9" } }, 404)));
    await expect(getBitcallOtpActivation("act_nope")).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });

  it("lists activations without an activationId filter, which is the reconciliation read", async () => {
    const fetchMock = vi.fn().mockImplementation(() => json({
      data: [
        { activationId: "act_2", status: "received", code: "111111" },
        { activationId: "act_1", status: "expired" },
        { activationId: "act_1", status: "expired" },
        { status: "waiting" },
      ],
      meta: { total: 3 },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const list = await listBitcallOtpActivations({ status: "received", page: 1, pageSize: 50 });
    // De-duplicated, and a row with no id is dropped: it cannot be polled or matched.
    expect(list.map((a) => a.activationId)).toEqual(["act_2", "act_1"]);
    const { url } = lastCall(fetchMock);
    expect(url.pathname).toBe("/v1/otp/activations");
    expect(url.searchParams.get("status")).toBe("received");
    expect(url.searchParams.has("activationId")).toBe(false);
  });

  it("maps an unrecognised status to unknown rather than leaking a provider name", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: { activationId: "a", status: "PROVIDER_INTERNAL_HOLD" } })));
    expect((await getBitcallOtpActivation("a")).status).toBe("unknown");
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ data: { activationId: "a", status: "Activating" } })));
    expect((await getBitcallOtpActivation("a")).status).toBe("activating");
    expect(OTP_ACTIVATION_STATUSES).toContain("refunded");
  });

  it("separates a cancel cooldown from a closed reactivation window", async () => {
    // Cancel too soon: lifts on its own, nothing charged, so waiting is correct.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() =>
      json({ error: { code: "CANCELLATION_NOT_AVAILABLE_YET", message: "wait", requestId: "r1" } }, 409)));
    const cancelError = await cancelBitcallOtpActivation("a").catch((caught: unknown) => caught) as BitcallError;
    expect(classifyRetry(cancelError.code)).toBe("retry_after_acting");
    expect(isAmbiguousBitcallOutcome(cancelError)).toBe(false);

    // Reactivation window closed: canReactivate was only ever a hint. Not charged,
    // and retrying is pointless — the answer is a new number.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() =>
      json({ error: { code: "REACTIVATION_UNAVAILABLE", message: "closed", requestId: "r2" } }, 409)));
    const reactivateError = await reactivateBitcallOtpActivation("a").catch((caught: unknown) => caught) as BitcallError;
    expect(classifyRetry(reactivateError.code)).toBe("do_not_retry");
    expect(isAmbiguousBitcallOutcome(reactivateError)).toBe(false);
  });

  it("treats a refund as something that happens to the order, not an endpoint to call", async () => {
    // "An order reaches refunded on its own — cancelling a number before its code
    // arrives returns the rental. There is no refund endpoint to call."
    const fetchMock = vi.fn().mockImplementation(() => json({ data: { activationId: "a", status: "refunded" } }));
    vi.stubGlobal("fetch", fetchMock);
    await cancelBitcallOtpActivation("a");
    expect(lastCall(fetchMock).url.pathname).toBe("/v1/otp/activations/a/cancel");
    expect((await getBitcallOtpActivation("a")).status).toBe("refunded");
  });
});

it("reads the settlement amount and currency together on activation receipts", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ data: {
    activationId: "act_1", status: "waiting", price: { amount: 0.42, currency: "EUR" },
  } })));
  expect(await getBitcallOtpActivation("act_1")).toMatchObject({ price: 0.42, currency: "EUR" });
});

it("keeps Bitcall pool prices and stock separate from service aggregates", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({
    data: [{
      name: "adidas", slug: "adidas", availableCount: 42780784,
      price: { min: 0.336276, max: 52.29522, average: 5.820161, currency: "EUR" },
      pools: [
        { serviceId: "ALPHA-46-adidas", price: { amount: 0.336276, currency: "EUR" }, availableCount: 9999 },
        { serviceId: "ALPHA-229-adidas", price: { amount: 1.345104, currency: "EUR" }, availableCount: 5851 },
      ],
    }],
    meta: { page: 1, pageSize: 50, total: 1, totalPages: 1, hasNext: false },
  })));
  const [service] = await listBitcallOtpServices({ pageSize: 50 });
  expect(service.offers).toMatchObject([
    { serviceId: "ALPHA-46-adidas", price: 0.336276, currency: "EUR", availableCount: 9999 },
    { serviceId: "ALPHA-229-adidas", price: 1.345104, currency: "EUR", availableCount: 5851 },
  ]);
});

it("rejects another activation's code or terminal status", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ data: { activationId: "other", status: "received", code: "123456" } })));
  await expect(getBitcallOtpActivation("expected")).rejects.toMatchObject({ code: "SERVICE_RESPONSE_INVALID" });
});
