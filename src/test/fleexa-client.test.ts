import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ limit: vi.fn() }));
vi.mock("@/lib/platform/rate-limit", () => ({ createRateLimiter: () => runtime.limit }));

import { checkFleexaWallet, getFleexaBalance, buyFleexaEmail, buyFleexaRental, buyFleexaSmsNumber, checkFleexaEmail, listFleexaRentAreas, listFleexaSmsServices } from "@/lib/providers/fleexa";

beforeEach(() => {
  vi.stubEnv("FLEEXA_API_KEY", "provider-secret");
  vi.stubEnv("FLEEXA_BASE_URL", "");
  vi.stubEnv("FLEEXA_API_URL", "");
  runtime.limit.mockResolvedValue({ allowed: true });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("supplier client safety", () => {
  it("never calls the supplier when shared budgeting fails", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    runtime.limit.mockResolvedValueOnce({ allowed: false, unavailable: true }).mockResolvedValueOnce({ allowed: false });
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ code: "RATE_LIMIT_UNAVAILABLE" });
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends paid actions as POST with the key in headers, never in the URL", async () => {
    // One payload carrying every alias so each parser finds its own field.
    const receipt = { data: { request_id: "req-1", phone_number: "+2348000000000", email_id: "mail-1", email: "inbox@example.test", rental_id: "rent-1" } };
    // A Response body can only be read once, so build a fresh one per call.
    const fetchMock = vi.fn().mockImplementation(() => new Response(JSON.stringify(receipt), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await buyFleexaSmsNumber({ country: "ng" })).toMatchObject({ requestId: "req-1", number: "+2348000000000" });
    expect(await buyFleexaEmail()).toMatchObject({ emailId: "mail-1", address: "inbox@example.test" });
    expect(await buyFleexaRental({ area: "ng", months: 1 })).toMatchObject({ rentalId: "rent-1" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const paths = ["/sms4/buy", "/email/buy", "/rent/sms4/buy"];
    fetchMock.mock.calls.forEach((call, index) => {
      const [url, init] = call as [string, RequestInit & { headers: Record<string, string> }];
      expect(url.endsWith(paths[index]), url).toBe(true);
      // The key must ride in headers: a key in a query string ends up in logs.
      expect(url).not.toContain("provider-secret");
      expect(init.method).toBe("POST");
      expect(init.redirect).toBe("error");
      expect(init.headers.Authorization).toBe("Bearer provider-secret");
      expect(init.headers["X-API-Key"]).toBeUndefined();
    });
  });

  it("records a rental reference before rejecting an incomplete paid receipt", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { rental_id: "rent-incomplete" } }), { status: 200 })));
    const accepted = vi.fn().mockResolvedValue(undefined);
    await expect(buyFleexaRental({ area: "ng", months: 1 }, accepted))
      .rejects.toMatchObject({ code: "INCOMPLETE_RECEIPT" });
    expect(accepted).toHaveBeenCalledOnce();
    expect(accepted).toHaveBeenCalledWith("rent-incomplete");
  });

  it("polls the purchased inbox and extracts an OTP from HTML when the API omits a code field", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: {
        messages: [{
          subject: "Confirm your email",
          from: "security@example.com",
          html: "<p>Your verification code is <strong>482901</strong></p>",
          received_at: "2026-11-08T08:00:00Z",
        }],
      },
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await checkFleexaEmail("mail/1");
    expect(result.code).toBe("482901");
    expect(result.messages).toMatchObject([{
      subject: "Confirm your email",
      from: "security@example.com",
      code: "482901",
      receivedAt: "2026-11-08T08:00:00Z",
    }]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://fleexa.com.ng/developer/email/check/mail%2F1");
  });

  it("rejects credential-exfiltrating base URLs and never follows redirects", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    for (const url of ["http://fleexa.com.ng/developer", "https://attacker.test/developer", "https://fleexa.com.ng/developer?next=evil", "https://fleexa.com.ng:443/other"]) {
      vi.stubEnv("FLEEXA_BASE_URL", url);
      await expect(listFleexaSmsServices()).rejects.toMatchObject({ code: "INVALID_BASE_URL" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("FLEEXA_BASE_URL", "https://fleexa.com.ng/developer");
    await listFleexaSmsServices();
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://fleexa.com.ng/developer/sms4/apps");
    expect(options.redirect).toBe("error");
    expect(options.headers).toMatchObject({ Authorization: "Bearer provider-secret" });
  });

  it("reports an unfunded account as a funding refusal, not an outage", async () => {
    // Fleexa refuses an unfunded account in prose — sometimes even with a 200 and
    // success:false. Both used to land as a generic 502, which is why an empty
    // balance rendered as "catalogue unavailable, retry".
    const refuse = (payload: unknown, status: number) => {
      vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Response(JSON.stringify(payload), { status })));
    };

    refuse({ success: false, message: "Insufficient balance to complete this request" }, 200);
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ status: 402, code: "INSUFFICIENT_BALANCE" });

    refuse({ message: "Not enough funds. provider-secret" }, 402);
    const refusal = await listFleexaSmsServices().catch((error: unknown) => error) as Error;
    expect(refusal).toMatchObject({ status: 402, code: "INSUFFICIENT_BALANCE" });
    // Classified, never echoed: upstream text can carry the key or the balance.
    expect(refusal.message).not.toMatch(/provider-secret|not enough funds/i);

    // A credential complaint stays an outage even when it mentions a balance.
    refuse({ success: false, message: "Invalid API key. Balance: 0" }, 200);
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ status: 502, code: "UPSTREAM_ERROR" });
  });

  it("handles nested listing shapes, explicit country codes and bounded, sanitized errors", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { apps: [{ serviceName: "Signal", country_code: "US", price: 500, stock: 4 }, { serviceName: "Other", country_code: "US", price: "", stock: "  " }] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { areas: [{ id: "area", country_code: "GB", name: "London", monthly_price: 500, stock: 2 }] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "provider-secret" }), { status: 400 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200, headers: { "content-length": "1048577" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { unexpected: "shape" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await listFleexaSmsServices()).toEqual([
      { id: "Signal", name: "Signal", country: "US", priceNgn: 500, stock: 4 },
      { id: "Other", name: "Other", country: "US", priceNgn: null, stock: null },
    ]);
    expect((await listFleexaRentAreas())[0]).toMatchObject({ country: "GB" });
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ message: "Provider request failed", code: "UPSTREAM_ERROR" });
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(listFleexaSmsServices()).rejects.toMatchObject({ code: "INVALID_CATALOG" });
  });
});

it.each([
  [{ amount: 0, wallet_balance: "4,500.00" }, 4500],
  [{ balance: 0, wallet_balance: 4500 }, null],
  [{ balance: "0.00" }, 0],
  [{ balance: "unknown", amount: 0 }, null],
] as const)("checks wallet fields without inventing a zero: %j", async (data, balance) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data })));
  expect(await getFleexaBalance()).toEqual({ balance, currency: "NGN" });
});

it("compares wallet figures without disclosing profile data", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ balance: 0 }))
    .mockResolvedValueOnce(Response.json({ data: { wallet_balance: "4,500.00", email: "private" } }));
  vi.stubGlobal("fetch", fetcher);
  const message = await checkFleexaWallet();
  expect(message).toContain("₦4,500.00");
  expect(message).toContain("figures differ");
  expect(message).not.toContain("private");
  for (const [, init] of fetcher.mock.calls) {
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer provider-secret");
    expect(init.headers["X-API-Key"]).toBeUndefined();
  }
});
it("distinguishes denied access from zero funds", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("private", { status: 401 })).mockResolvedValueOnce(new Response("private", { status: 403 })));
  const message = await checkFleexaWallet();
  expect(message).toMatch(/401.*\n.*403/);
  expect(message).not.toMatch(/private|₦/);
});

it.each([["4500.75", "0.00", 4500.75, 0], ["0.00", "4500.00", 0, 4500], ["bad", "4500", null, 4500]] as const)("separates main %s and restricted bonus %s", async (balance, bonus_balance, main, bonus) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ balance, bonus_balance, currency: "NGN" })));
  expect(await getFleexaBalance()).toEqual({ balance: main, bonusBalance: bonus, currency: "NGN" });
});

it("reads nested rental history and SMS using the supplier rental ID", async () => {
  const { listFleexaRentals, getFleexaRentalSms } = await import("@/lib/providers/fleexa");
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: { list: [
    { id: 42, mobile_number: "+12025550199", expire_at: "2027-01-04", area_code: "US" },
  ] } })).mockResolvedValueOnce(Response.json({ data: { list: [{ sender: "Example", content: "test", timestamp: "2026-12-01" }] } }));
  vi.stubGlobal("fetch", fetcher);
  expect(await listFleexaRentals()).toEqual([{ id: "42", number: "+12025550199", expiresAt: "2027-01-04", area: "US" }]);
  expect((await getFleexaRentalSms("42")).messages).toMatchObject([{ from: "Example", body: "test", at: "2026-12-01" }]);
  expect(fetcher.mock.calls[1][0]).toMatch(/sms4\/sms\?rentalId=42$/);
});
it("checks SMS5 using the explicit period and final NGN quote without spending", async () => {
  const { checkRentalEngine, rentalQuoteKobo } = await import("@/lib/providers/fleexa");
  const responses = [[{ area_code: "US" }], [{ service_name: "telegram", price_ngn: "30880.00" }],
    { serviceName: "telegram", durations: [{ duration: "1d", price_ngn: "2360.50" }] }, { duration: "1d", price_ngn: "2360.50" }];
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: responses.shift(), exchange_rate: 1600 }));
  vi.stubGlobal("fetch", fetcher);
  expect(await checkRentalEngine("sms5")).toContain("₦2360.50");
  expect(fetcher.mock.calls[3][0]).toContain("/rent/sms5/pricing?appName=telegram&period=1d");
  await expect(rentalQuoteKobo("sms5", "telegram", "sevenDay")).rejects.toMatchObject({ code: "INVALID_PERIOD" });
  expect(fetcher.mock.calls.map(([, init]) => init.method)).toEqual(Array(4).fill("GET"));
});
it.each(["WAITING", "RECEIVED", "CANCELED", "EXPIRED"])("separates %s from the email code", async code => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { code, code_received: "001234", sms: "001234" } })));
  const result = await checkFleexaEmail("em_1");
  expect(result.activationStatus).toBe(code);
  expect(result.code).toBe(code === "RECEIVED" ? "001234" : null);
  expect(result.messages).toHaveLength(code === "RECEIVED" ? 1 : 0);
});
it("reads the domain price without converting again and cancels by requestId", async () => {
  const { listFleexaEmailDomains, cancelFleexaEmail } = await import("@/lib/providers/fleexa");
  const send = vi.fn().mockResolvedValueOnce(Response.json({ site: "telegram", exchange_rate: 1600, data: [{ name: "@example.com", count: 3, cost: 0.5, price_ngn: "880.00" }] }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal("fetch", send);
  expect(await listFleexaEmailDomains("telegram")).toEqual([{ site: "telegram", domain: "@example.com", stock: 3, priceNgn: 880 }]);
  await cancelFleexaEmail("em_1");
  expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({ requestId: "em_1" });
});
it.each([true, false])("checks Travel eSIM readiness using only catalogue reads (enabled: %s)", async enabled => {
  const { checkFleexaTravelEsim } = await import("@/lib/providers/fleexa");
  const plan = { id: "ng-1", scope: "country", country_code: "NG", type: "data", currency: "NGN", price_ngn: 1700 };
  const rows = [{ service: "esim", enabled, currency: "NGN" }, [{ scope: "country", code: "NG", plan_count: 12, currency: "NGN" }], [plan], { ...plan, supports_topup: true }];
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ success: true, data: rows.shift() }));
  vi.stubGlobal("fetch", fetcher);
  expect(await checkFleexaTravelEsim()).toContain(enabled ? "₦1700.00" : "disabled");
  expect(fetcher).toHaveBeenCalledTimes(enabled ? 4 : 1);
  for (const [url, init] of fetcher.mock.calls) {
    expect(init.method).toBe("GET");
    expect(url).toMatch(/\/esim\/(status|destinations|catalog)/);
  }
});
it("uses the US service-specific NGN quote rather than converting the apps USD rate", async () => {
  const { getFleexaSms4Quote } = await import("@/lib/providers/fleexa");
  const send = vi.fn().mockResolvedValueOnce(Response.json({ data: [{ name: "telegram", quantity: 50, api_rate_usd: "0.35" }] }))
    .mockResolvedValueOnce(Response.json({ data: { serviceName: "telegram", price_ngn: "672.00", exchange_rate: 1600 } }));
  vi.stubGlobal("fetch", send);
  expect(await listFleexaSmsServices()).toMatchObject([{ country: "US", stock: 50, priceNgn: null }]);
  expect(await getFleexaSms4Quote("telegram")).toMatchObject({ priceKobo: 67200 });
  expect(send.mock.calls[1][0]).toContain("/sms4/prices?serviceName=telegram");
});
it.each(["WAITING", "RECEIVED", "CANCELED", "EXPIRED"])("never presents SMS4 state %s as a code", async code => {
  const { checkFleexaSms } = await import("@/lib/providers/fleexa");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { code, sms_code: "012-345" } })));
  expect((await checkFleexaSms("42")).code).toBe(code === "RECEIVED" ? "012-345" : null);
});
it.each([true, false])("reports US OTP 5 stock separately from approval (%s)", async approved => {
  const { checkFleexaOtp5 } = await import("@/lib/providers/fleexa");
  const send = vi.fn().mockResolvedValueOnce(Response.json({ data: [
    { id: "whatsapp", quantity: 120, price_ngn: "806.40" }, { id: "telegram", quantity: 0, price_ngn: "672.00" },
  ] })).mockResolvedValueOnce(Response.json({ data: { service: "whatsapp", approved, status: approved ? "approved" : "pending", request: "private" } }));
  vi.stubGlobal("fetch", send);
  const report = await checkFleexaOtp5();
  expect(report).toContain("2 rows · 1 stocked");
  expect(report).toContain(approved ? "approval: approved" : "approval: not confirmed");
  expect(report).not.toContain("private");
  expect(send.mock.calls.map(([, options]) => options.method)).toEqual(["GET", "GET"]);
});
it("checks Nigeria via the SMS6 country map, not global starting prices", async () => {
  const { checkFleexaOtp6Nigeria } = await import("@/lib/providers/fleexa");
  const send = vi.fn().mockResolvedValueOnce(Response.json({ data: { "901": { id: "901", code: "ng" } } }))
    .mockResolvedValueOnce(Response.json({ data: [{ id: "a", available: 2, price_ngn: "268.80" }, { id: "b", quantity: 0, price_ngn: 1 }] }));
  vi.stubGlobal("fetch", send);
  expect(await checkFleexaOtp6Nigeria()).toContain("1 of 2 rows with stock and NGN prices · Lowest listed supplier price: ₦268.80");
  expect(send.mock.calls[1][0]).toContain("/sms6/apps?countryId=901");
  expect(send.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET"]);
});
it("does not substitute US inventory if Nigeria is missing", async () => {
  const { checkFleexaOtp6Nigeria } = await import("@/lib/providers/fleexa");
  const send = vi.fn().mockResolvedValueOnce(Response.json({ data: { "187": { id: "187", code: "us" } } }));
  vi.stubGlobal("fetch", send);
  expect(await checkFleexaOtp6Nigeria()).toContain("Nigeria coverage unconfirmed");
  expect(send).toHaveBeenCalledTimes(1);
});
it("retains the pending order reference for reconciliation without exposing it in JSON or retrying", async () => {
  const { checkFleexaTravelEsim } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async () => Response.json({ success: false, error_code: "ESIM_CONFIRMATION_PENDING", order_id: "private-id", message: "insufficient balance private" }, { status: 503 }));
  vi.stubGlobal("fetch", send);
  const error = await checkFleexaTravelEsim().catch(e => e);
  expect(error).toMatchObject({ code: "ESIM_CONFIRMATION_PENDING", pendingOrderId: "private-id" });
  expect(JSON.stringify(error)).not.toContain("private");
  expect(send).toHaveBeenCalledTimes(1);
});
it.each([[400,"EARLY_CANCEL_LOCKED"],[404,"ESIM_PLAN_NOT_FOUND"],[409,"ESIM_NOT_READY"],[503,"ESIM_SERVICE_UNAVAILABLE"]] as const)("recognises %s %s without exposing provider messages", async (status, code) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false, code, message: "private" }, { status })));
  await expect(listFleexaSmsServices()).rejects.toMatchObject({ code, status, message: "Provider request declined" });
});

it.each([
  [{ balance: 0, data: { balance: "4500.00" } }, null],
  [{ balance: 0, bonus_balance: 0, wallet_balance: 4500 }, null],
  [{ bonus_balance: 0, data: { balance: "4500.00" } }, 4500],
  [{ wallet_balance: "4.5e3" }, null],
  [{ currency: "USD", data: { currency: "NGN", balance: 4500 } }, null],
  [{ balance: "4,500.00", data: { wallet_balance: 4500 } }, 4500],
] as const)("checks for inconsistent wallet envelopes: %j", async (response, balance) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(response)));
  expect((await getFleexaBalance()).balance).toBe(balance);
});

it("uses only SMS6 for the selected Nigerian OTP from discovery to delivery and cancellation", async () => {
  vi.stubEnv("OTP_SALES_ROUTE", "fleexa");
  vi.stubEnv("FLEEXA_API_KEY", "flx_test_key");
  vi.stubEnv("BITCALL_KEY_ID", "also-configured");
  const { bitcallOtpItemsForCountry, findOtpCheckoutOffer } = await import("@/lib/services/numbers/otp-catalog");
  const { readOtpOffersForSupplier } = await import("@/lib/services/numbers/otp-suppliers");
  const { fulfillPlan, cancelUpstream } = await import("@/lib/services/fulfillment");
  const { readNumberCode } = await import("@/lib/services/numbers/number-code-sync");
  const send = vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.split("/sms6/")[1];
    if (path === "countries") return Response.json({ data: { "901": { id: 901, code: "NG" } } });
    if (path === "apps") return Response.json({ data: [{ id: "wa", name: "WhatsApp", available: 3, price_ngn: "268.80" }] });
    if (path === "buy") {
      expect(JSON.parse(String(init.body))).toEqual({ countryId: "901", serviceName: "wa" });
      return Response.json({ data: { requestId: 123, phoneNumber: "+2348000000000", amount_paid: "268.80" } });
    }
    if (path === "check/123") return Response.json({ data: { code: "RECEIVED", sms_code: "012345" } });
    if (path === "cancel") return Response.json({ success: true });
    throw new Error("Unexpected route");
  });
  vi.stubGlobal("fetch", send);
  const read = await readOtpOffersForSupplier("fleexa", "ng", "Nigeria", undefined, "checkout");
  const [card] = bitcallOtpItemsForCountry(read.offers, "ng", "Nigeria");
  expect(card.action).toBeTruthy();
  const { listing } = await findOtpCheckoutOffer("ng", card.id, { refresh: true });
  const result = await fulfillPlan(listing!.plan, { otpOfferId: card.id, onOtpAttempt: vi.fn(), onOtpAccepted: vi.fn() });
  expect(result).toMatchObject({ provider: "fleexa", providerRequestId: "sms6:123", providerCostNgn: 269 });
  expect((await readNumberCode(result)).code).toBe("012345");
  await cancelUpstream({ ...result, service: "numbers" });
  expect(send.mock.calls.filter(([url]) => url.endsWith("/buy"))).toHaveLength(1);
  expect(send.mock.calls.every(([url]) => url.includes("/sms6/"))).toBe(true);
});

it.each([
  ["same activation", { requestId: 123, code: "RECEIVED", sms_code: "001234" }, true],
  ["different activation", { requestId: 124, code: "WAITING" }, false],
  ["cancelled", { requestId: 123, status: "active", code: "CANCELLED" }, false],
  ["expired", { requestId: 123, code: "WAITING", expires_at: "2000-01-01" }, false],
] as const)("SMS6 delayed number: %s", async (_, detail, valid) => {
  const { buyFleexaSms6 } = await import("@/lib/providers/fleexa");
  const events: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    events.push(`${init.method} ${new URL(url).pathname.split("/sms6/")[1]}`);
    return Response.json({ data: init.method === "POST" ? { requestId: 123 } : { ...detail, phoneNumber: "+2348000000000" } });
  });
  const purchase = buyFleexaSms6("sms6:901:wa", id => { events.push(id); });
  if (valid) await expect(purchase).resolves.toMatchObject({ number: "+2348000000000", code: "001234" });
  else await expect(purchase).rejects.toMatchObject({ code: "AMBIGUOUS_PURCHASE" });
  expect(events).toEqual(["POST buy", "sms6:123", "GET check/123"]);
});

it.each([{status:"expired"}, {code:"CANCELLED"}, {refunded:true}, {activation_id:124}, {expires_at:1000000000}, {expiresAt:"invalid"}])("SMS6 never settles a conflicting immediate number: %j", async detail => {
  const { buyFleexaSms6 } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async () => Response.json({data:{requestId:123,phoneNumber:"+2348000000000",...detail}}));
  vi.stubGlobal("fetch",send);
  const accepted = vi.fn();
  await expect(buyFleexaSms6("sms6:901:wa",accepted)).rejects.toMatchObject({code:"AMBIGUOUS_PURCHASE"});
  expect(accepted).toHaveBeenCalledWith("sms6:123");
  expect(send).toHaveBeenCalledTimes(1);
});
it("SMS6 honours Unix expiry and keeps leading zeroes on immediate SMS",async()=>{
  const { buyFleexaSms6 } = await import("@/lib/providers/fleexa");
  const expiry = Math.floor(Date.now()/1000)+300;
  vi.stubGlobal("fetch",async()=>Response.json({data:{requestId:123,phoneNumber:"+2348000000000",expires_at:expiry,smsCode:"001234"}}));
  expect(await buyFleexaSms6("sms6:901:wa")).toMatchObject({code:"001234",expiresAt:new Date(expiry*1000).toISOString()});
});

it.each([{status:"expired"},{status:"pending"},{refunded:true},{months:1},{expires_at:"invalid"},{expiresAt:1000000000},{phone:"unavailable"}])("retains the paid rental ID but rejects conflicting activation %j", async detail => {
  const send = vi.fn(async () => Response.json({data:{rental_id:"rent-1",phone:"+2348000000000",...detail}}));
  vi.stubGlobal("fetch",send);
  const accepted = vi.fn();
  await expect(buyFleexaRental({area:"ng",months:2},accepted)).rejects.toMatchObject({code:"INCOMPLETE_RECEIPT"});
  expect(accepted).toHaveBeenCalledWith("rent-1");
  expect(send).toHaveBeenCalledTimes(1);
});
it("uses the earliest confirmed rental deadline with Unix seconds or milliseconds", async () => {
  const end = Math.floor(Date.now()/1000)+86400*30;
  vi.stubGlobal("fetch",async()=>Response.json({data:{rental_id:"rent-1",phone:"+2348000000000",months:"1",expires_at:end,end_date:(end+3600)*1000}}));
  expect((await buyFleexaRental({area:"ng",months:1})).expiresAt).toBe(new Date(end*1000).toISOString());
});

it("shares concurrent SMS6 country directory reads while keeping each country's app prices separate", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  let release!: (response: Response) => void;
  const directory = new Promise<Response>(resolve => { release = resolve; });
  const send = vi.fn((url: string) => url.endsWith("/sms6/countries") ? directory : Promise.resolve(Response.json({ data: [
    { id: "wa", name: "WhatsApp", available: 4, price_ngn: url.endsWith("=1") ? 500 : 900 },
  ] })));
  vi.stubGlobal("fetch", send);
  const nigeria = fleexaSms6Apps("ng");
  const usa = fleexaSms6Apps("us");
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  release(Response.json({ data: { "1": { id: "1", code: "ng" }, "2": { id: "2", code: "us" } } }));
  expect(await nigeria).toMatchObject([{ ref: "sms6:1:wa", costNgn: 500 }]);
  expect(await usa).toMatchObject([{ ref: "sms6:2:wa", costNgn: 900 }]);
  expect(send).toHaveBeenCalledTimes(3);
});

it("never shares a browsing country read with a fresh checkout read", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  let directoryReads = 0;
  const send = vi.fn((url: string) => {
    if (url.endsWith("/sms6/countries")) return ++directoryReads === 1 ? pending : Promise.resolve(Response.json({ data: { "2": { id: "2", code: "us" } } }));
    return Promise.resolve(Response.json({ data: [{ id: "wa", name: "WhatsApp", available: 4, price_ngn: 900 }] }));
  });
  vi.stubGlobal("fetch", send);
  const browsing = fleexaSms6Apps("ng");
  await vi.waitFor(() => expect(directoryReads).toBe(1));
  const checkout = await fleexaSms6Apps("us", { freshCountry: true });
  expect(checkout).toMatchObject([{ ref: "sms6:2:wa" }]);
  expect(directoryReads).toBe(2);
  release(Response.json({ data: { "1": { id: "1", code: "ng" } } }));
  await browsing;
});

it("does not request SMS6 app stock if the country read outlives the caller", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  const send = vi.fn(() => pending);
  vi.stubGlobal("fetch", send);
  const controller = new AbortController();
  const result = fleexaSms6Apps("ng", { signal: controller.signal });
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  controller.abort();
  release(Response.json({ data: { "1": { id: "1", code: "ng" } } }));
  await expect(result).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});

it("does not retain a failed SMS6 directory read", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  let calls = 0;
  const send = vi.fn(async (url: string) => {
    if (!url.endsWith("/sms6/countries")) return Response.json({ data: [{ id: "wa", name: "WhatsApp", available: 1, price_ngn: 300 }] });
    calls++;
    if (calls === 1) return Response.json({ message: "unavailable" }, { status: 503 });
    return Response.json({ data: { "1": { id: "1", code: "ng" } } });
  });
  vi.stubGlobal("fetch", send);
  await expect(fleexaSms6Apps("ng")).rejects.toThrow();
  expect(await fleexaSms6Apps("ng")).toMatchObject([{ ref: "sms6:1:wa" }]);
  expect(calls).toBe(2);
});

it("returns an empty array when an SMS6 destination country is not in the directory without throwing an outage", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async (url: string) => {
    if (url.endsWith("/sms6/countries")) return Response.json({ data: { "1": { id: "1", code: "ng" } } });
    return Response.json({ data: [] });
  });
  vi.stubGlobal("fetch", send);
  const result = await fleexaSms6Apps("de");
  expect(result).toEqual([]);
});

it("parses array-formatted SMS6 country lists and diverse price field names", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async (url: string) => {
    if (url.endsWith("/sms6/countries")) {
      return Response.json({ data: [{ countryId: "1", country_code: "NG", name: "Nigeria" }] });
    }
    return Response.json({
      data: [
        { app_id: "wa", service_name: "WhatsApp", available: 5, price: 350 },
        { service_id: "tg", serviceName: "Telegram", count: 10, rate: 200 },
        { id: "go", name: "Google", stock: 2, amount: "150.50" },
      ],
    });
  });
  vi.stubGlobal("fetch", send);
  const apps = await fleexaSms6Apps("ng", { freshCountry: true });
  expect(apps).toHaveLength(3);
  expect(apps[0]).toMatchObject({ ref: "sms6:1:wa", name: "WhatsApp", stock: 5, costNgn: 350 });
  expect(apps[1]).toMatchObject({ ref: "sms6:1:tg", name: "Telegram", stock: 10, costNgn: 200 });
  expect(apps[2]).toMatchObject({ ref: "sms6:1:go", name: "Google", stock: 2, costNgn: 151 });
});

it("matches USA when Fleexa SMS6 directory lists country as USA or United States", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async (url: string) => {
    if (url.endsWith("/sms6/countries")) {
      return Response.json({
        data: {
          "187": { id: "187", code: "usa", name: "USA" },
          "1": { id: "1", code: "ng", name: "Nigeria" },
        },
      });
    }
    return Response.json({
      data: [
        { id: "wa", name: "WhatsApp", available: 12, price_ngn: 600 },
        { id: "tg", name: "Telegram", available: 20, price_ngn: 450 },
      ],
    });
  });
  vi.stubGlobal("fetch", send);
  const usApps = await fleexaSms6Apps("us", { freshCountry: true });
  expect(usApps).toHaveLength(2);
  expect(usApps[0]).toMatchObject({ ref: "sms6:187:wa", name: "WhatsApp", stock: 12, costNgn: 600 });
  expect(usApps[1]).toMatchObject({ ref: "sms6:187:tg", name: "Telegram", stock: 20, costNgn: 450 });
});

it("does not fail when multiple entries match USA and correctly extracts unmetered stock flag", async () => {
  const { fleexaSms6Apps } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async (url: string) => {
    if (url.endsWith("/sms6/countries")) {
      return Response.json({
        data: {
          "187": { id: "187", code: "usa", name: "USA" },
          "188": { id: "188", code: "us", name: "United States" },
        },
      });
    }
    return Response.json({
      data: [
        { id: "wa", name: "WhatsApp", available: 1, cost_ngn: 600 },
        { id: "tg", name: "Telegram", count: 25, price_kobo: 45000 },
      ],
    });
  });
  vi.stubGlobal("fetch", send);
  const usApps = await fleexaSms6Apps("us", { freshCountry: true });
  expect(usApps).toHaveLength(2);
  // available: 1 is unmetered pool availability (stock: null)
  expect(usApps[0]).toMatchObject({ name: "WhatsApp", stock: null, costNgn: 600 });
  expect(usApps[1]).toMatchObject({ name: "Telegram", stock: 25, costNgn: 450 });
});

it("resolves SMS4 app prices via quotes when /sms4/apps does not embed price fields", async () => {
  const { quoteFleexaSms4App } = await import("@/lib/providers/fleexa");
  const send = vi.fn(async (url: string) => {
    if (url.includes("/sms4/prices?serviceName=whatsapp")) {
      return Response.json({ data: { serviceName: "whatsapp", price_ngn: 650 } });
    }
    if (url.includes("/sms4/prices?serviceName=telegram")) {
      return Response.json({ data: { serviceName: "telegram", price_ngn: 450 } });
    }
    return Response.json({ data: [] });
  });
  vi.stubGlobal("fetch", send);
  const wa = await quoteFleexaSms4App("whatsapp");
  const tg = await quoteFleexaSms4App("telegram");
  expect(wa).toBe(650);
  expect(tg).toBe(450);
});
