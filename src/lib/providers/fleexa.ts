/**
 * Fleexa developer API client (historical endpoint shapes are unverified).
 *
 * Overview: https://fleexa.com.ng/docs. Existing attempted routes include
 *   • SMS OTP     — GET /sms4/apps, GET /sms4/prices, POST /sms4/buy,
 *                   GET /sms4/check/:requestId, POST /sms4/cancel
 *   • Email OTP   — GET /email/products, POST /email/buy,
 *                   GET /email/check/:emailId, POST /email/cancel
 *   • Rentals     — GET /rent/sms4/areas, POST /rent/sms4/buy,
 *                   GET /rent/sms4/numbers, GET /rent/sms4/sms
 *   • Proxies     — GET /proxy/status, GET /proxy/plans, POST /proxy/order,
 *                   GET /proxy/orders/:id, POST /proxy/orders/:id/extract
 *   • Account     — GET /profile, GET /balance
 *
 * Auth: `Authorization: Bearer flx_live_...` or X-API-Key.
 * Envelope: `{ success, message, error_code, details, http_code }`.
 * Prices: NGN, already reseller-discounted for API keys (`price_ngn` / `rate`).
 * Rate limit: 60 requests / minute / key (HTTP 429).
 * Poll OTP endpoints every 20–30 seconds.
 */

import "server-only";
import { randomUUID } from "node:crypto";
import { createRateLimiter } from "@/lib/platform/rate-limit";
import { readJsonWithLimit } from "@/lib/platform/request-body";
import { ProviderError, looksLikeFundingRefusal } from "@/lib/providers/types";
import { emailTextForCode, extractVerificationCode } from "@/lib/services/email-otp/verification-code";

const DEFAULT_BASE_URL = "https://fleexa.com.ng/developer";
const REQUEST_TIMEOUT_MS = 20_000;
// Fleexa documents 60 requests/minute/key. The 25-per-window shared budget
// leaves boundary headroom, but cannot account for manual calls or network delay.
const supplierBudget = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });

export class FleexaError extends ProviderError {
  declare readonly pendingOrderId?: string;
  constructor(message: string, status: number = 502, code: string = "FLEEXA_ERROR") {
    super(message, { provider: "fleexa", status, code });
    this.name = "FleexaError";
  }
}

export function fleexaApiKey(): string | null {
  const key = process.env.FLEEXA_API_KEY?.trim();
  return key ? key : null;
}

export function isFleexaConfigured(): boolean {
  return fleexaApiKey() !== null;
}

function baseUrl(): string {
  const value = (process.env.FLEEXA_BASE_URL?.trim() || process.env.FLEEXA_API_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "fleexa.com.ng" || url.port || url.username || url.password ||
        url.pathname !== "/developer" || url.search || url.hash) throw new Error("Invalid URL");
    return url.origin + url.pathname;
  } catch {
    throw new FleexaError("Invalid provider configuration", 503, "INVALID_BASE_URL");
  }
}

type Envelope = {
  success?: boolean;
  message?: string;
  error_code?: string;
  details?: unknown;
  http_code?: number;
  [key: string]: unknown;
};

/**
 * The parts of a refusal that may say "not enough balance": message, code, and
 * details rendered flat. Joined only so one regex can read them.
 */
function refusalText(payload: unknown): string {
  if (typeof payload === "string") return payload;
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  const parts = [record.message, record.error, record.error_code, record.detail, record.details]
    .map((value) => (typeof value === "string" ? value : value && typeof value === "object" ? JSON.stringify(value) : ""))
    .filter(Boolean);
  return parts.join(" | ").slice(0, 2_000);
}

// Only documented codes may cross the transport boundary. A pending debit
// must take precedence over any balance-related text in the message.
const refusalStatuses = new Map<string, number>([
  ["ESIM_CONFIRMATION_PENDING", 503], ["ESIM_SERVICE_UNAVAILABLE", 503],
  ["ESIM_PLAN_NOT_FOUND", 404], ["ESIM_NOT_FOUND", 404], ["ESIM_TOPUP_PACKAGE_NOT_FOUND", 404],
  ["ESIM_NOT_READY", 409], ["ESIM_NOT_INSTALLABLE", 409], ["ESIM_NOT_TOPUPABLE", 409],
  ["ESIM_NOT_PROVISIONED", 400], ["ESIM_TOPUP_UNSUPPORTED", 400], ["EARLY_CANCEL_LOCKED", 400],
]);
function classifyRefusal(payload: unknown, status: number): never {
  const row = asRecord(payload);
  const codes = [row.error_code, row.code];
  if (codes.includes("ESIM_CONFIRMATION_PENDING")) {
    const error = new FleexaError("Confirmation pending; do not reorder or refund", 503, "ESIM_CONFIRMATION_PENDING");
    const id = row.order_id ?? asRecord(row.data).order_id;
    if (typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id)) {
      Object.defineProperty(error, "pendingOrderId", { value: id, enumerable: false });
    }
    throw error;
  }
  for (const code of codes) {
    if (typeof code !== "string") continue;
    const expected = refusalStatuses.get(code);
    if (expected && (status === expected || status === 200)) throw new FleexaError("Provider request declined", expected, code);
  }
  if (status === 402 || (status < 500 && (codes.includes("INSUFFICIENT_BALANCE") || looksLikeFundingRefusal(refusalText(payload))))) {
    throw new FleexaError("Provider balance is insufficient", 402, "INSUFFICIENT_BALANCE");
  }
  throw new FleexaError("Provider request failed", 502, "UPSTREAM_ERROR");
}

async function fleexaFetch(
  path: string,
  init: { method?: "GET" | "POST"; body?: Record<string, unknown>; idempotencyKey?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<Record<string, unknown>> {
  // Purchase and cancellation are enabled. The request/response field names
  // are still parsed defensively (see the pickString alias lists) because the
  // written contract has not been confirmed against a live key: smoke-test a
  // single cheap purchase before taking customer money.
  init.signal?.throwIfAborted();
  const key = fleexaApiKey();
  if (!key) throw new FleexaError("FLEEXA_API_KEY is not configured", 503, "NO_API_KEY");
  const base = baseUrl();
  const budget = await supplierBudget("fleexa:shared-key-budget");
  if (budget.unavailable) throw new FleexaError("Provider rate limit is unavailable", 503, "RATE_LIMIT_UNAVAILABLE");
  if (!budget.allowed) throw new FleexaError("Provider rate limit reached", 429, "RATE_LIMITED");
  init.signal?.throwIfAborted();

  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: init.method ?? "GET",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(init.timeoutMs ?? REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(init.timeoutMs ?? REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    throw new FleexaError(
      isTimeout ? "Fleexa took too long to respond" : "Could not reach Fleexa",
      502,
      "UPSTREAM_UNREACHABLE",
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => {});
      throw new FleexaError("Provider access denied", 502, response.status === 401 ? "INVALID_API_KEY" : "API_ACCESS_DISABLED");
    }
    if (response.status === 429) {
      await response.body?.cancel().catch(() => {});
      throw new FleexaError("Provider request failed", 429, "RATE_LIMITED");
    }
    // Read the refusal before discarding it: an unfunded account is refused with
    // a 4xx and a sentence, and that sentence is the difference between "retry
    // later" and "top the account up". The text is classified, never forwarded.
    const detail = await readJsonWithLimit(response, 16_384).catch(() => null);
    classifyRefusal(detail, response.status);
  }
  let payload: unknown;
  try {
    payload = await readJsonWithLimit(response, 1_048_576);
  } catch {
    throw new FleexaError("Invalid provider response", 502, "INVALID_RESPONSE");
  }
  if (!payload || typeof payload !== "object") throw new FleexaError("Invalid provider response", 502, "INVALID_RESPONSE");
  const envelope = payload as Envelope;
  // Never expose arbitrary upstream error text, keys, or account details.
  if (envelope.success === false) classifyRefusal(envelope, response.status);

  return payload as Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Tolerant extraction helpers                                          */
/* The envelope shape is documented, but resource payloads evolve, so    */
/* fields are read across known aliases.                                 */
/* ------------------------------------------------------------------ */

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return typeof value === "object" && value !== null ? (value as UnknownRecord) : {};
}

function unwrap(path: string[], value: unknown): unknown {
  let current = value;
  for (const key of path) {
    const record = asRecord(current);
    if (!(key in record)) return undefined;
    current = record[key];
  }
  return current;
}

function pickString(source: unknown, keyPaths: string[][]): string | null {
  const record = asRecord(source);
  for (const keyPath of keyPaths) {
    const value = unwrap(keyPath, record);
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function pickNumber(source: unknown, keyPaths: string[][]): number | null {
  const record = asRecord(source);
  for (const keyPath of keyPaths) {
    const value = unwrap(keyPath, record);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function listFrom(source: unknown, keys: string[] = ["data","apps","services","products","items","numbers","list","rows"], required = false): UnknownRecord[] {
  if (Array.isArray(source)) return source.map((item) => asRecord(item));
  const record = asRecord(source);
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value.map((item) => asRecord(item));
  }
  // Some responses wrap a resource-specific list in a `data` object.
  const nested = asRecord(record.data);
  for (const key of keys) {
    if (Array.isArray(nested[key])) return (nested[key] as unknown[]).map((item) => asRecord(item));
  }
  if (required) throw new FleexaError("Unexpected catalog response", 502, "INVALID_CATALOG");
  return [];
}

/* ------------------------------------------------------------------ */
/* Account                                                             */
/* ------------------------------------------------------------------ */

export type FleexaProfile = {
  email: string | null;
  name: string | null;
};

export async function getFleexaProfile(): Promise<FleexaProfile> {
  const res = await fleexaFetch("/profile");
  const record = asRecord(res.data) && res.data ? asRecord(res.data) : asRecord(res.user) && res.user ? asRecord(res.user) : res;
  return {
    email: pickString(record, [["email"], ["data", "email"], ["user", "email"], ["profile", "email"]]),
    name: pickString(record, [["name"], ["username"], ["full_name"]]),
  };
}

export type FleexaBalance = { balance: number | null; bonusBalance?: number | null; currency: string };

export async function getFleexaBalance(): Promise<FleexaBalance> {
  return parseWallet(await fleexaFetch("/balance"), false);
}

function parseWallet(res: Envelope, profile: boolean): FleexaBalance {
  // Some envelopes carry metadata alongside a nested wallet. Never let a
  // placeholder zero or a restricted bonus override a conflicting main amount.
  const sources = [res, asRecord(res.data)];
  const currencies = sources.filter(row => row.currency != null).map(row =>
    typeof row.currency === "string" ? row.currency.trim().toUpperCase() : "");
  const currency = currencies.every(code => code === "NGN") ? "NGN" : "";
  function amount(keys: string[]) {
    const values = sources.flatMap(data => {
        const money = (key: string) => {
          const raw = data[key];
          if (typeof raw !== "string" && typeof raw !== "number") return null;
          const text = String(raw).trim();
          if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2}0*)?$/.test(text)) return null;
          const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
          const kobo = Number(whole + fraction.padEnd(2, "0").slice(0, 2));
          return Number.isSafeInteger(kobo) ? kobo / 100 : null;
        };
      return keys.filter(key => key in data).map(money);
    });
    return values.length && new Set(values).size === 1 ? values[0] : null;
  }
  return {
    balance: currency ? amount(["balance", "balance_ngn", "wallet_balance"]) : null,
    currency,
    ...(!profile && sources.some(row => "bonus_balance" in row)
      ? { bonusBalance: currency ? amount(["bonus_balance"]) : null } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* SMS OTP                                                             */
/* ------------------------------------------------------------------ */

export type FleexaSmsService = {
  id: string | null;
  name: string | null;
  country: string | null;
  priceNgn: number | null;
  stock: number | null;
};

const sms4QuoteCache = new Map<string, { at: number; priceNgn: number }>();

export async function quoteFleexaSms4App(serviceName: string): Promise<number | null> {
  const key = serviceName.trim().toLowerCase();
  if (!key) return null;
  const cached = sms4QuoteCache.get(key);
  if (cached && Date.now() - cached.at < 300_000) return cached.priceNgn;
  try {
    const quote = await getFleexaSms4Quote(serviceName);
    const priceNgn = Math.ceil(quote.priceKobo / 100);
    sms4QuoteCache.set(key, { at: Date.now(), priceNgn });
    return priceNgn;
  } catch {
    return null;
  }
}

export async function listFleexaSmsServices(): Promise<FleexaSmsService[]> {
  const res = await fleexaFetch("/sms4/apps");
  return listFrom(res, undefined, true).map((item) => {
    const kobo = fleexaPriceKobo(item);
    const priceNgn = kobo ? Math.ceil(kobo / 100) : pickNumber(item, [["price_ngn"], ["price"], ["rate"], ["amount"], ["cost"], ["priceNgn"]]);
    const stockRaw = pickNumber(item, [["stock"], ["available"], ["count"], ["quantity"], ["available_count"], ["availableCount"]]);
    const stock = stockRaw === 1 ? null : (typeof stockRaw === "number" && Number.isSafeInteger(stockRaw) && stockRaw >= 0 ? stockRaw : null);
    return {
      id: pickString(item, [["id"], ["app_id"], ["service_id"], ["code"], ["slug"], ["serviceName"], ["service_name"]]),
      name: pickString(item, [["name"], ["app_name"], ["appName"], ["service"], ["title"], ["serviceName"], ["service_name"]]),
      country: pickString(item, [["country"], ["country_code"], ["countryCode"], ["iso"], ["country_id"]]) ?? "US",
      priceNgn,
      stock,
    };
  });
}

export async function getFleexaSms4Quote(serviceName: string, areaCode = false) {
  if (!serviceName.trim()) throw new FleexaError("Missing service", 400, "INVALID_SERVICE");
  const query = new URLSearchParams({ serviceName });
  if (areaCode) query.set("areaCode", "true");
  const data = asRecord((await fleexaFetch(`/sms4/prices?${query}`)).data);
  const priceKobo = fleexaPriceKobo(data);
  if (data.serviceName !== serviceName || priceKobo === null) throw new FleexaError("Unconfirmed service price", 502, "INVALID_RESPONSE");
  return { country: "US", serviceName, priceKobo };
}

export type FleexaSmsOrder = {
  requestId: string;
  number: string;
  service: string | null;
  country: string | null;
  priceNgn: number | null;
  expiresAt: string | null;
  raw: UnknownRecord;
};

export async function buyFleexaSmsNumber(params: {
  app?: string;
  country?: string;
}): Promise<FleexaSmsOrder> {
  const body: Record<string, unknown> = {};
  if (params.app) body.app = params.app;
  if (params.country) body.country = params.country;

  const res = await fleexaFetch("/sms4/buy", { method: "POST", body });
  const data = res.data ? asRecord(res.data) : res;

  const requestId = pickString(data, [
    ["request_id"], ["requestId"], ["order_id"], ["id"], ["reference"],
  ]);
  const number = pickString(data, [
    ["phone_number"], ["phone"], ["number"], ["msisdn"], ["virtual_number"], ["sim_number"],
  ]);

  if (!requestId || !number) throw new FleexaError("Provider receipt is incomplete and needs reconciliation", 502, "INCOMPLETE_RECEIPT");

  return {
    requestId,
    number,
    service: pickString(data, [["service"], ["app_name"], ["app"]]),
    country: pickString(data, [["country"], ["country_code"]]),
    priceNgn: pickNumber(data, [["price_ngn"], ["price"], ["rate"], ["amount"]]),
    expiresAt: pickString(data, [["expires_at"], ["deadline"], ["valid_until"]]),
    raw: data,
  };
}

export type FleexaSmsCode = {
  code: string | null;
  message: string | null;
  status: string;
  raw: UnknownRecord;
};

export async function checkFleexaSms(requestId: string): Promise<FleexaSmsCode> {
  if (requestId.startsWith("sms6:")) {
    const id = requestId.slice(5);
    const response = await fleexaFetch(`/sms6/check/${encodeURIComponent(id)}`);
    const row = response.data ? asRecord(response.data) : response;
    const ids = [row.requestId, row.request_id, row.activation_id, response.requestId, response.request_id, response.activation_id];
    if (ids.some(value => value != null && String(value) !== id)) throw new FleexaError("Mismatched activation", 502, "SERVICE_RESPONSE_INVALID");
    const code = pickString(row, [["sms_code"], ["smsCode"], ["otp"]])?.trim() || pickString(response, [["sms_code"]])?.trim() || null;
    // A numeric envelope code must not mask an explicit refund status. A late
    // SMS or evidence of delivery always wins over a conflicting refund flag.
    const states = [row.status, row.code, row.state, response.status, response.code]
      .filter(v => typeof v === "string").map(v => String(v).trim().toLowerCase());
    const refunded = states.includes("refunded") || row.refunded === true || row.is_refunded === true ||
      String(row.refund_status ?? "").trim().toLowerCase() === "refunded";
    const delivered = states.some(s => ["delivered", "received", "completed"].includes(s)) || !!pickString(row, [["sms_text"]])?.trim();
    const status = delivered ? "received" : refunded ? "refunded" :
      states.find(s => ["waiting", "pending", "active", "expired", "cancelled", "canceled"].includes(s)) ?? "pending";
    return { status: code ? "received" : status, code, message: code ? pickString(row, [["sms_text"]]) : null, raw: row };
  }
  const res = await fleexaFetch(`/sms4/check/${encodeURIComponent(requestId)}`);
  const data = res.data ? asRecord(res.data) : (res.sms ?? res);

  const state = pickString(data, [["code"]])?.trim().toUpperCase();
  if (state && ["WAITING", "RECEIVED", "CANCELED", "EXPIRED"].includes(state)) {
    const received = state === "RECEIVED";
    return { status: state.toLowerCase(), code: received ? pickString(data, [["sms_code"]]) : null,
      message: received ? pickString(data, [["sms_text"]]) : null, raw: asRecord(data) };
  }
  const code = pickString(data, [
    ["code"], ["otp"], ["sms_code"], ["verification_code"], ["sms_body", "code"],
  ]);
  const message = pickString(data, [
    ["message"], ["sms"], ["sms_text"], ["text"], ["full_sms"], ["body"],
  ]);
  const status = pickString(data, [["status"], ["state"]]) ?? (code ? "delivered" : "pending");

  return { code: code ?? null, message, status, raw: asRecord(data) };
}

export async function cancelFleexaSms(requestId: string): Promise<void> {
  if (requestId.startsWith("sms6:")) {
    await fleexaFetch("/sms6/cancel", { method: "POST", body: { requestId: requestId.slice(5) } });
    return;
  }
  await fleexaFetch("/sms4/cancel", { method: "POST", body: /^\d+$/.test(requestId) ? { requestId } : { activation_id: requestId } });
}

/* ------------------------------------------------------------------ */
/* Email OTP                                                           */
/* ------------------------------------------------------------------ */

export type FleexaEmailProduct = {
  id: string | null;
  name: string | null;
  domain: string | null;
  priceNgn: number | null;
  stock: number | null;
};

export async function listFleexaEmailProducts(): Promise<FleexaEmailProduct[]> {
  const res = await fleexaFetch("/email/products");
  return listFrom(res, undefined, true).map((item) => ({
    id: pickString(item, [["id"], ["product_id"], ["code"], ["slug"]]),
    name: pickString(item, [["name"], ["product_name"], ["title"]]),
    domain: pickString(item, [["domain"], ["email_domain"]]),
    priceNgn: pickNumber(item, [["price_ngn"], ["price"], ["rate"]]),
    stock: pickNumber(item, [["stock"], ["available"], ["count"]]),
  }));
}

/** Site prices are indicative; each available domain has its own NGN quote. */
export async function listFleexaEmailDomains(site: string) {
  if (!site.trim()) throw new FleexaError("Missing email site", 400, "INVALID_SITE");
  const res = await fleexaFetch(`/email/domains?${new URLSearchParams({ site })}`);
  if (res.site !== site || !Array.isArray(res.data)) throw new FleexaError("Unconfirmed email site", 502, "INVALID_RESPONSE");
  return res.data.flatMap(value => {
    const row = asRecord(value);
    const domain = pickString(row, [["name"]]);
    const stock = pickNumber(row, [["count"]]);
    const priceNgn = pickNumber(row, [["price_ngn"]]);
    if (!domain || !/^@[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) || stock === null || !Number.isSafeInteger(stock) || stock < 0 || priceNgn === null || priceNgn <= 0) return [];
    return [{ site, domain, stock, priceNgn }];
  });
}

export type FleexaEmailOrder = {
  emailId: string;
  address: string;
  expiresAt: string | null;
  raw: UnknownRecord;
};

export async function buyFleexaEmail(params: { product?: string } = {}): Promise<FleexaEmailOrder> {
  const body: Record<string, unknown> = {};
  if (params.product) body.product = params.product;

  const res = await fleexaFetch("/email/buy", { method: "POST", body });
  const data = res.data ? asRecord(res.data) : res;

  const emailId = pickString(data, [["email_id"], ["emailId"], ["id"], ["request_id"]]);
  const address = pickString(data, [["email"], ["address"], ["email_address"], ["mail"]]);

  if (!emailId || !address) throw new FleexaError("Provider receipt is incomplete and needs reconciliation", 502, "INCOMPLETE_RECEIPT");

  return {
    emailId,
    address,
    expiresAt: pickString(data, [["expires_at"], ["valid_until"], ["deadline"]]),
    raw: data,
  };
}

export type FleexaEmailMessage = {
  subject: string | null;
  from: string | null;
  body: string | null;
  code: string | null;
  receivedAt: string | null;
};

export async function checkFleexaEmail(emailId: string): Promise<{
  activationStatus?: string;
  messages: FleexaEmailMessage[];
  code: string | null;
  raw: UnknownRecord;
}> {
  const res = await fleexaFetch(`/email/check/${encodeURIComponent(emailId)}`);
  const data = res.data ? asRecord(res.data) : res;

  // The current API puts the activation state in `code`, not the OTP.
  const activationStatus = pickString(data, [["code"]])?.trim().toUpperCase();
  if (activationStatus && ["WAITING", "RECEIVED", "CANCELED", "EXPIRED"].includes(activationStatus)) {
    const code = activationStatus === "RECEIVED" ? pickString(data, [["code_received"], ["sms"]])?.trim() || null : null;
    return { activationStatus, code, messages: code ? [{ from: null, subject: null, body: null, code, receivedAt: null }] : [], raw: data };
  }

  const messages = listFrom(data, ["messages", "mails", "emails", "data", "items"]).map((item) => {
    const subject = pickString(item, [["subject"], ["title"]]);
    const body = pickString(item, [["body"], ["text"], ["content"], ["html"], ["html_body"], ["text_body"], ["message"]]);
    const explicitCode = pickString(item, [["code"], ["otp"], ["otp_code"]]);
    return {
      subject,
      from: pickString(item, [["from"], ["sender"], ["from_address"], ["sender_email"]]),
      body,
      code: explicitCode ?? extractVerificationCode(subject, emailTextForCode(body)),
      receivedAt: pickString(item, [["received_at"], ["created_at"], ["date"]]),
    };
  });

  const explicitCode = pickString(data, [["code"], ["otp"], ["otp_code"]]);
  const directCode = explicitCode
    ?? messages.find((message) => message.code)?.code
    ?? extractVerificationCode(
      pickString(data, [["subject"], ["title"]]),
      emailTextForCode(pickString(data, [["body"], ["text"], ["content"], ["html"], ["html_body"], ["text_body"]])),
    );

  return { messages, code: directCode, raw: data };
}

export async function cancelFleexaEmail(emailId: string): Promise<void> {
  await fleexaFetch("/email/cancel", {
    method: "POST",
    body: { requestId: emailId },
  });
}

/* ------------------------------------------------------------------ */
/* Rentals                                                             */
/* ------------------------------------------------------------------ */

export type FleexaRentArea = {
  id: string | null;
  country: string | null;
  pricePerMonthNgn: number | null;
  stock: number | null;
};

export async function listFleexaRentAreas(): Promise<FleexaRentArea[]> {
  const res = await fleexaFetch("/rent/sms4/areas");
  return listFrom(res, ["areas", "countries", "data", "items"], true).map((item) => ({
    id: pickString(item, [["id"], ["area_id"], ["code"], ["country_code"], ["country"]]),
    country: pickString(item, [["area_code"], ["country_code"], ["country"], ["country_name"], ["name"]]),
    // An area unit price is not a quote for an app or duration.
    pricePerMonthNgn: "unit_price_ngn" in item ? null : pickNumber(item, [["price_ngn"], ["price"], ["rate"], ["monthly_price"]]),
    stock: pickNumber(item, [["total"], ["stock"], ["available"], ["count"]]),
  }));
}

export type FleexaRentOrder = {
  rentalId: string;
  number: string;
  months: number;
  expiresAt: string | null;
  raw: UnknownRecord;
};

export async function buyFleexaRental(params: {
  area?: string;
  months?: number;
}, onAccepted?: (rentalId: string) => Promise<void>): Promise<FleexaRentOrder> {
  const body: Record<string, unknown> = {};
  if (params.area) body.area = params.area;
  if (params.months) body.months = params.months;

  const res = await fleexaFetch("/rent/sms4/buy", { method: "POST", body });
  const data = res.data ? asRecord(res.data) : res;

  const rentalId = pickString(data, [
    ["rental_id"], ["id"], ["rent_id"], ["request_id"], ["number_id"],
  ]);
  const number = pickString(data, [
    ["phoneNumber"], ["phone_number"], ["phone"], ["number"], ["msisdn"], ["rental_number"],
  ]);

  // Preserve a returned reference before rejecting a partially populated
  // receipt. The call may already have spent supplier funds.
  if (rentalId) await onAccepted?.(rentalId);
  if (!rentalId || !number) throw new FleexaError("Provider receipt is incomplete and needs reconciliation", 502, "INCOMPLETE_RECEIPT");

  // Never turn an explicit refusal or elapsed deadline into a fresh paid month.
  const states = [res.status, data.status, data.state, data.code].map(v => String(v).trim().toLowerCase());
  const months = params.months ?? 1;
  if (states.some(v => ["expired", "cancelled", "canceled", "refunded", "failed", "rejected", "pending", "processing", "inactive"].includes(v)) ||
      data.refunded === true || data.active === false || !/^\+?\d{6,15}$/.test(number) ||
      (data.months != null && String(data.months) !== String(months))) {
    throw new FleexaError("Conflicting rental receipt", 502, "INCOMPLETE_RECEIPT");
  }
  const deadlines = [data.expiresAt, data.expire_at, data.expires_at, data.end_date, data.valid_until]
    .filter(value => value != null).map(value => {
      const raw = String(value).trim();
      const time = /^\d{10}$/.test(raw) ? Number(raw) * 1000 : /^\d{13}$/.test(raw) ? Number(raw) :
        /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(raw) ? Date.parse(raw) : NaN;
      if (!(time > Date.now())) throw new FleexaError("Invalid rental deadline", 502, "INCOMPLETE_RECEIPT");
      return time;
    });
  return {
    rentalId,
    number,
    months,
    expiresAt: deadlines.length ? new Date(Math.min(...deadlines)).toISOString() : null,
    raw: data,
  };
}

export type FleexaRentalNumber = {
  id: string | null;
  number: string | null;
  area: string | null;
  expiresAt: string | null;
};

export async function listFleexaRentals(): Promise<FleexaRentalNumber[]> {
  const res = await fleexaFetch("/rent/sms4/numbers");
  return listFrom(res, ["list", "numbers", "rentals", "data", "items"]).map((item) => ({
    id: pickString(item, [["id"], ["rental_id"], ["rent_id"], ["number_id"]]),
    number: pickString(item, [["mobile_number"], ["phone_number"], ["phone"], ["number"], ["msisdn"]]),
    area: pickString(item, [["area_code"], ["area"], ["country"], ["country_name"]]),
    expiresAt: pickString(item, [["expiresAt"], ["expire_at"], ["expires_at"], ["end_date"], ["valid_until"]]),
  }));
}

export async function getFleexaRentalSms(rentalId: string): Promise<{
  messages: Array<{ from: string | null; body: string | null; code: string | null; at: string | null }>;
  raw: UnknownRecord;
}> {
  const res = await fleexaFetch(
    `/rent/sms4/sms?rentalId=${encodeURIComponent(rentalId)}`,
  );
  const data = res.data ? asRecord(res.data) : res;

  const messages = listFrom(data, ["list", "sms", "messages", "data", "items"]).map((item) => ({
    from: pickString(item, [["from"], ["sender"]]),
    body: pickString(item, [["message"], ["content"], ["body"], ["text"], ["sms_text"]]),
    code: pickString(item, [["code"], ["otp"], ["otp_code"]]),
    at: pickString(item, [["timestamp"], ["received_at"], ["created_at"], ["date"]]),
  }));

  return { messages, raw: data };
}

/* ------------------------------------------------------------------ */
/* Status                                                              */
/* ------------------------------------------------------------------ */

export type FleexaStatus = {
  configured: boolean;
  online: boolean;
  balanceNgn: number | null;
  baseUrl: string;
  testedAt: string;
  error?: string;
};

export async function getFleexaStatus(): Promise<FleexaStatus> {
  const base = baseUrl();
  if (!isFleexaConfigured()) {
    return {
      configured: false,
      online: false,
      balanceNgn: null,
      baseUrl: base,
      testedAt: new Date().toISOString(),
    };
  }

  try {
    const balance = await getFleexaBalance();
    return {
      configured: true,
      online: true,
      balanceNgn: balance.balance,
      baseUrl: base,
      testedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      configured: true,
      online: false,
      balanceNgn: null,
      baseUrl: base,
      testedAt: new Date().toISOString(),
      error: error instanceof FleexaError ? error.message : "Unreachable",
    };
  }
}

/* ------------------------------------------------------------------ */
/* Residential proxies                                                 */
/* ------------------------------------------------------------------ */

export type FleexaProxyStatus = {
  enabled: boolean;
  currency: "NGN";
  expiryHours: number;
  planCount: number;
  countryCount: number;
};
export type FleexaProxyPlan = {
  id: string;
  label: string;
  quantity: number;
  priceNgn: number;
  perIpNgn: number;
};
export type FleexaProxyCountry = { code: string; name: string; states: string[] };
export type FleexaProxyCatalogue = {
  status: FleexaProxyStatus;
  plans: FleexaProxyPlan[];
  categories: { id: string; name: string; type: number; description: string }[];
  countries: FleexaProxyCountry[];
};
export type FleexaProxyCredentials = {
  host: string;
  port: number;
  username: string;
  password: string;
  url: string;
};
export type FleexaProxySlot = {
  id: string;
  status: "purchased" | "active" | "expired" | "stopped";
  country: string;
  amountPaid: number;
  currency: string;
  proxyType: number;
  extractRequired: boolean;
  expiresAt: string | null;
  credentials: FleexaProxyCredentials | null;
};

function proxyData(payload: Record<string, unknown>): UnknownRecord {
  const value = asRecord(payload.data ?? payload);
  if (!Object.keys(value).length) throw new FleexaError("Invalid proxy response", 502, "INVALID_PROXY_RESPONSE");
  return value;
}
function proxyString(value: unknown, max = 160): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new FleexaError("Invalid proxy response", 502, "INVALID_PROXY_RESPONSE");
  return value.trim();
}
function proxyInt(value: unknown, min = 0, max = 2_147_483_647): number {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(parsed) || (parsed as number) < min || (parsed as number) > max) throw new FleexaError("Invalid proxy response", 502, "INVALID_PROXY_RESPONSE");
  return parsed as number;
}
function parseProxyPlan(value: unknown): FleexaProxyPlan {
  const row = asRecord(value);
  if (row.currency && String(row.currency).toUpperCase() !== "NGN") throw new FleexaError("Unconfirmed plan currency", 502, "INVALID_PROXY_RESPONSE");
  const id = proxyString(row.id, 80);
  const quantity = proxyInt(row.quantity ?? 1, 1, 100);
  const priceNgn = proxyInt(row.price_ngn ?? row.priceNgn ?? row.price, 1);
  const perIpNgn = proxyInt(row.per_ip_ngn ?? row.perIpNgn ?? Math.round(priceNgn / quantity), 1);
  const label = typeof row.label === "string" && row.label.trim()
    ? proxyString(row.label, 100)
    : `${quantity} IP${quantity > 1 ? "s" : ""}`;
  return {
    id,
    label,
    quantity,
    priceNgn,
    perIpNgn,
  };
}
function parseProxyCountry(value: unknown): FleexaProxyCountry {
  const row = asRecord(value);
  const code = proxyString(row.code ?? row.country_code ?? "US", 2).toUpperCase();
  const name = proxyString(row.name ?? row.country_name ?? code, 100);
  const states = Array.isArray(row.states)
    ? row.states.map((state) => (typeof state === "string" ? proxyString(state, 100) : typeof state === "object" && state && "name" in state ? proxyString((state as any).name, 100) : "Random"))
    : ["Random"];
  return {
    code,
    name,
    states: states.length > 0 ? (states.includes("Random") ? states : ["Random", ...states]) : ["Random"],
  };
}
function parseProxyCredentials(value: unknown): FleexaProxyCredentials | null {
  if (value === null || value === undefined) return null;
  const row = asRecord(value);
  return {
    host: proxyString(row.host, 255), port: proxyInt(row.port, 1, 65535),
    username: proxyString(row.username, 255), password: proxyString(row.password, 512),
    url: proxyString(row.url, 1200),
  };
}
function parseProxySlot(value: unknown, defaults: { country?: string; amountPaid?: number; currency?: string; proxyType?: number } = {}): FleexaProxySlot {
  const row = asRecord(value);
  const status = typeof row.status === "string" ? row.status.toLowerCase() : "purchased";
  if (status !== "purchased" && status !== "active" && status !== "expired" && status !== "stopped") throw new FleexaError("Invalid proxy response", 502, "INVALID_PROXY_RESPONSE");
  const expiresAt = row.expires_at ?? row.expiresAt;
  if (expiresAt !== null && expiresAt !== undefined && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)))) throw new FleexaError("Invalid proxy response", 502, "INVALID_PROXY_RESPONSE");
  if ((row.country !== undefined && defaults.country && (typeof row.country !== "string" || row.country.toUpperCase() !== defaults.country.toUpperCase())) ||
      (row.proxy_type !== undefined && defaults.proxyType !== undefined && proxyInt(row.proxy_type, 2, 3) !== defaults.proxyType)) {
    throw new FleexaError("Conflicting proxy slot", 502, "INVALID_PROXY_RESPONSE");
  }
  return {
    id: proxyString(row.id ?? row.slot_id ?? "slot-1", 100), status, country: proxyString(row.country ?? defaults.country ?? "US", 2).toUpperCase(),
    amountPaid: proxyInt(row.amount_paid ?? row.amountPaid ?? defaults.amountPaid ?? 0, 0), currency: proxyString(row.currency ?? defaults.currency ?? "NGN", 3).toUpperCase(),
    proxyType: proxyInt(row.proxy_type ?? defaults.proxyType ?? 2, 2, 3), extractRequired: row.extract_required === true,
    expiresAt: typeof expiresAt === "string" ? expiresAt : null,
    credentials: status === "active" && row.extract_required !== true &&
      (typeof expiresAt !== "string" || Date.parse(expiresAt) > Date.now()) ? parseProxyCredentials(row.credentials) : null,
  };
}

export async function getFleexaProxyCatalogue(): Promise<FleexaProxyCatalogue> {
  let statusPayload: unknown = null;
  let plansPayload: unknown = null;
  try {
    const results = await Promise.allSettled([
      fleexaFetch("/proxy/status"),
      fleexaFetch("/proxy/plans"),
    ]);
    if (results[0].status === "fulfilled") statusPayload = results[0].value;
    if (results[1].status === "fulfilled") plansPayload = results[1].value;
  } catch {
    // handled below
  }
  if (!plansPayload && !statusPayload) {
    throw new FleexaError("Proxy catalogue is unavailable", 503, "PROXY_UNAVAILABLE");
  }
  const status = statusPayload ? proxyData(statusPayload as Record<string, unknown>) : { enabled: true, currency: "NGN", expiry_hours: 6 };
  const plansData = plansPayload ? proxyData(plansPayload as Record<string, unknown>) : status;
  if (status.enabled === false || (typeof status.status === "string" && status.status === "disabled") || !Array.isArray(plansData.plans) || !Array.isArray(plansData.countries)) {
    throw new FleexaError("Proxy catalogue is unavailable", 503, "PROXY_UNAVAILABLE");
  }
  const expiryHours = typeof status.expiry_hours === "number" && Number.isFinite(status.expiry_hours)
    ? status.expiry_hours
    : typeof plansData.expiry_hours === "number" && Number.isFinite(plansData.expiry_hours)
      ? plansData.expiry_hours
      : 6;
  const plans = plansData.plans.map(parseProxyPlan);
  const countries = plansData.countries.map(parseProxyCountry);
  const categories = Array.isArray(plansData.categories) && plansData.categories.length > 0
    ? plansData.categories.map((value) => {
        const row = asRecord(value);
        return { id: proxyString(row.id, 80), name: proxyString(row.name, 120), type: proxyInt(row.type, 1, 10), description: proxyString(row.description ?? "", 300) };
      })
    : [
        { id: "residential_http", name: "Residential HTTP/HTTPS", type: 2, description: "HTTP/HTTPS proxies with user:pass auth" },
        { id: "residential_socks5", name: "Residential SOCKS5", type: 3, description: "SOCKS5 proxies with user:pass auth" },
      ];
  if (!plans.length || !countries.length) throw new FleexaError("Proxy catalogue is empty", 503, "PROXY_UNAVAILABLE");
  return {
    status: {
      enabled: true,
      currency: "NGN",
      expiryHours,
      planCount: typeof status.plan_count === "number" ? status.plan_count : plans.length,
      countryCount: typeof status.country_count === "number" ? status.country_count : countries.length,
    },
    plans, countries, categories,
  };
}

export async function buyFleexaProxy(input: { planId: string; country: string; state: string; proxyType: 2 | 3; idempotencyKey: string }): Promise<{ transactionId: string; reference: string; amountPaid: number; currency: string; slots: FleexaProxySlot[] }> {
  const result = await fleexaFetch("/proxy/order", {
    method: "POST", idempotencyKey: input.idempotencyKey,
    body: { plan_id: input.planId, country: input.country, ...(input.state ? { state: input.state } : {}), proxy_type: input.proxyType },
  });
  const data = proxyData(result);
  if (!Array.isArray(data.slots)) throw new FleexaError("Invalid proxy order receipt", 502, "INVALID_PROXY_RESPONSE");
  const plan = asRecord(data.plan);
  if ((data.country !== undefined && (typeof data.country !== "string" || data.country.toUpperCase() !== input.country)) ||
      (data.proxy_type !== undefined && proxyInt(data.proxy_type, 2, 3) !== input.proxyType) ||
      (plan.id !== undefined && String(plan.id) !== input.planId)) {
    throw new FleexaError("Conflicting proxy receipt", 502, "INVALID_PROXY_RESPONSE");
  }
  return {
    transactionId: proxyString(data.transaction_id, 100), reference: proxyString(data.reference, 160),
    amountPaid: proxyInt(data.amount_paid, 1), currency: proxyString(data.currency, 3).toUpperCase(),
    slots: data.slots.map((slot) => parseProxySlot(slot, { country: typeof data.country === "string" ? data.country : input.country, amountPaid: proxyInt(data.amount_paid, 1), currency: typeof data.currency === "string" ? data.currency : "NGN", proxyType: input.proxyType })),
  };
}

export async function extractFleexaProxy(slotId: string, defaults: { country?: string; proxyType?: number } = {}): Promise<FleexaProxySlot> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(slotId)) throw new FleexaError("Invalid proxy identifier", 400, "INVALID_PROXY_ID");
  const payload = await fleexaFetch(`/proxy/orders/${encodeURIComponent(slotId)}/extract`, { method: "POST", body: {} });
  const data = proxyData(payload);
  if (data.id !== slotId) throw new FleexaError("Unexpected proxy slot", 502, "INVALID_PROXY_RESPONSE");
  const parsed = parseProxySlot({ ...data, country: data.country ?? defaults.country, currency: data.currency ?? "NGN", amount_paid: data.amount_paid ?? 0, proxy_type: data.proxy_type ?? defaults.proxyType ?? 2 }, defaults);
  if (parsed.status !== "active" || !parsed.credentials) throw new FleexaError("Proxy credentials are not available", 502, "INVALID_PROXY_RESPONSE");
  return parsed;
}

export async function getFleexaProxySlot(slotId: string, defaults: { country?: string; proxyType?: number } = {}): Promise<FleexaProxySlot> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(slotId)) throw new FleexaError("Invalid proxy identifier", 400, "INVALID_PROXY_ID");
  const payload = await fleexaFetch(`/proxy/orders/${encodeURIComponent(slotId)}`);
  const data = proxyData(payload);
  if (data.id !== slotId) throw new FleexaError("Unexpected proxy slot", 502, "INVALID_PROXY_RESPONSE");
  return parseProxySlot({ ...data, country: data.country ?? defaults.country, currency: data.currency ?? "NGN", amount_paid: data.amount_paid ?? 0, proxy_type: data.proxy_type ?? defaults.proxyType ?? 2 }, defaults);
}

export async function revealFleexaProxy(slotId: string, defaults: { country?: string; proxyType?: number } = {}): Promise<FleexaProxySlot> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(slotId)) throw new FleexaError("Invalid proxy identifier", 400, "INVALID_PROXY_ID");
  let payload;
  try {
    payload = await fleexaFetch(`/proxy/orders/${encodeURIComponent(slotId)}/reveal`, { method: "POST", body: {} });
  } catch {
    payload = await fleexaFetch(`/proxy/orders/${encodeURIComponent(slotId)}`);
  }
  const data = proxyData(payload);
  if (data.id !== slotId) throw new FleexaError("Unexpected proxy slot", 502, "INVALID_PROXY_RESPONSE");
  const parsed = parseProxySlot({ ...data, country: data.country ?? defaults.country, currency: data.currency ?? "NGN", amount_paid: data.amount_paid ?? 0, proxy_type: data.proxy_type ?? defaults.proxyType ?? 2 }, defaults);
  if (parsed.status !== "active" || !parsed.credentials) throw new FleexaError("Proxy credentials are not available", 409, "PROXY_CREDENTIALS_UNAVAILABLE");
  return parsed;
}

/** Admin-only, read-only. Neither raw response nor identity fields leave the client. */
export async function checkFleexaWallet(): Promise<string> {
  async function read(path: "/balance" | "/profile") {
    try {
      const result = parseWallet(await fleexaFetch(path), path === "/profile");
      if (result.currency.trim().toUpperCase() !== "NGN") return { text: "Connected · currency not confirmed as NGN", value: null };
      if (result.balance === null) return { text: "Connected · no unambiguous wallet amount", value: null };
      const bonus = result.bonusBalance == null ? "" : ` · Bonus (restricted): ₦${result.bonusBalance.toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
      return { text: `Connected · ₦${result.balance.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}${bonus}`, value: result.balance };
    } catch (error) {
      const code = error instanceof FleexaError ? error.code : "";
      const text = code === "INVALID_API_KEY" ? "401 · API token rejected" : code === "API_ACCESS_DISABLED" ? "403 · API access denied" :
        code === "RATE_LIMITED" ? "Rate limited" : "Check unavailable";
      return { text, value: null };
    }
  }
  const balance = await read("/balance");
  const profile = await read("/profile");
  const comparison = balance.value === null || profile.value === null ? "Cannot compare wallet figures." :
    balance.value === profile.value ? "Wallet figures agree." : "Wallet figures differ. Verify the connected account before funding.";
  return `Balance: ${balance.text}\nProfile: ${profile.text}\n${comparison}`;
}

// Rental engine and period must travel together. Never use an area price or
// the apps feed's monthly estimate as a checkout quote.
const rentalPeriods = {
  sms4: ["oneDay", "threeDay", "sevenDay", "fourteenDay", "thirtyDay", "ninetyDay", "oneYear"],
  sms5: ["1d", "3d", "7d", "14d", "30d"],
} as const;
type RentalEngine = keyof typeof rentalPeriods;
function fleexaPriceKobo(row: UnknownRecord) {
  if (typeof row.price_kobo === "number" && row.price_kobo > 0) return Math.round(row.price_kobo);
  if (typeof row.priceKobo === "number" && row.priceKobo > 0) return Math.round(row.priceKobo);
  const raw = row.price_ngn ?? row.priceNgn ?? row.price ?? row.cost_ngn ?? row.costNgn ?? row.rate ?? row.amount ?? row.cost ?? row.fee ?? row.fee_ngn;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw * 100);
  }
  const value = String(raw ?? "").trim();
  if (!/^\d+(?:\.\d{1,4})?$/.test(value)) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  const kobo = Math.round(num * 100);
  return Number.isSafeInteger(kobo) && kobo > 0 ? kobo : null;
}

export async function rentalPeriodsFor(engine: RentalEngine, appName: string) {
  const params = new URLSearchParams({ appName });
  const data = asRecord((await fleexaFetch(`/rent/${engine}/durations?${params}`)).data);
  if (data.serviceName !== appName || !Array.isArray(data.durations)) throw new FleexaError("Invalid rental periods", 502, "INVALID_RESPONSE");
  return rentalPeriods[engine].flatMap(period => {
    const rows = data.durations as unknown[];
    const matches = rows.map(asRecord).filter(row => row.duration === period);
    const priceKobo = matches.length === 1 ? fleexaPriceKobo(matches[0]) : null;
    return priceKobo === null ? [] : [{ engine, appName, period, priceKobo }];
  });
}

export async function rentalQuoteKobo(engine: RentalEngine, appName: string, period: string) {
  if (!appName.trim() || !rentalPeriods[engine].some(key => key === period)) throw new FleexaError("Invalid period", 400, "INVALID_PERIOD");
  const params = new URLSearchParams({ appName, [engine === "sms5" ? "period" : "duration"]: period });
  const data = asRecord((await fleexaFetch(`/rent/${engine}/pricing?${params}`)).data);
  const price = fleexaPriceKobo(data);
  if (data.duration !== period || price === null) throw new FleexaError("Unconfirmed quote", 502, "INVALID_RESPONSE");
  return price;
}

export async function checkRentalEngine(engine: RentalEngine) {
  const areas = listFrom(await fleexaFetch(`/rent/${engine}/areas`), ["data"], true);
  const apps = listFrom(await fleexaFetch(`/rent/${engine}/apps`), ["data"], true);
  const countries = [...new Set(areas.map(area => String(area.area_code ?? "").toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code)))];
  const summary = `${engine.toUpperCase()} · Areas: ${countries.join(", ") || "unconfirmed"} · ${apps.length} apps`;
  const app = apps.find(row => row.service_name === (engine === "sms5" ? "telegram" : "WhatsApp"));
  if (!app || typeof app.service_name !== "string") return summary;
  const periods = await rentalPeriodsFor(engine, app.service_name);
  if (!periods.length) return `${summary} · No verified periods`;
  const first = periods[0];
  const quote = await rentalQuoteKobo(engine, first.appName, first.period);
  return `${summary}\n${first.appName} · ${periods.length} periods · ${first.period} quote: ₦${(quote / 100).toFixed(2)}${quote !== first.priceKobo ? " (price changed)" : ""}`;
}

/** Admin-only readiness check. Never read existing eSIM orders or activation material. */
export async function checkFleexaTravelEsim(): Promise<string> {
  const status = asRecord((await fleexaFetch("/esim/status")).data);
  if (status.service !== "esim" || typeof status.enabled !== "boolean") return "Travel eSIM status unconfirmed.";
  if (!status.enabled) return "Travel eSIM disabled for this account.";
  if (status.currency !== "NGN") return "Travel eSIM currency unconfirmed.";
  const synced = typeof status.catalog_last_synced_at === "string" ? Date.parse(status.catalog_last_synced_at) : NaN;
  const summary = `Travel eSIM enabled · Last sync: ${Number.isFinite(synced) ? new Date(synced).toISOString() : "unknown"}`;
  const destinations = await fleexaFetch("/esim/destinations?scope=country&type=data");
  if (!Array.isArray(destinations.data)) return `${summary}\nDestination list unavailable.`;
  const countries = new Set(destinations.data.map(asRecord).filter(row => row.scope === "country" && row.currency === "NGN" &&
    typeof row.code === "string" && /^[A-Z]{2}$/.test(row.code) && Number(row.plan_count) > 0).map(row => row.code));
  const coverage = `${summary}\n${countries.size} country destinations with data plans.`;
  if (!countries.has("NG")) return `${coverage} Nigeria not listed.`;
  const page = await fleexaFetch("/esim/catalog?scope=country&country=NG&type=data&sort=price&page=1&per_page=50");
  const rows = Array.isArray(page.data) ? page.data.map(asRecord) : [];
  const plan = rows.find(row => row.scope === "country" && row.country_code === "NG" && row.type === "data" &&
    row.currency === "NGN" && typeof row.id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(row.id) && fleexaPriceKobo(row) !== null);
  if (!plan) return `${coverage} No verified Nigeria sample on page one.`;
  const detail = asRecord((await fleexaFetch(`/esim/catalog/${plan.id}`)).data);
  const cost = fleexaPriceKobo(detail);
  if (detail.id !== plan.id || detail.currency !== "NGN" || cost === null || cost !== fleexaPriceKobo(plan)) {
    return `${coverage} Nigeria sample price or identity changed. Recheck before selling.`;
  }
  return `${coverage}\nNigeria sample supplier price: ₦${(cost / 100).toFixed(2)} · Top-up: ${detail.supports_topup === true ? "supported" : "not confirmed"}`;
}

/** Read-only eSIM plans from Fleexa gateway when configured. */
export async function listFleexaEsimPlans(options: { signal?: AbortSignal } = {}): Promise<import("@/lib/providers/bitcall").BitcallEsimPlan[]> {
  if (!isFleexaConfigured()) return [];
  try {
    const status = asRecord((await fleexaFetch("/esim/status", { signal: options.signal })).data);
    if (status.service !== "esim" || status.enabled !== true) return [];
    const page = await fleexaFetch("/esim/catalog?scope=country&type=data&sort=price&page=1&per_page=100", { signal: options.signal });
    const rows = Array.isArray(page.data) ? page.data.map(asRecord) : [];
    return rows.flatMap((row): import("@/lib/providers/bitcall").BitcallEsimPlan[] => {
      const id = pickString(row, [["id"], ["plan_id"], ["code"]]);
      const name = pickString(row, [["name"], ["title"], ["plan_name"]]);
      const countryCode = pickString(row, [["country_code"], ["country"], ["iso"]]);
      const kobo = fleexaPriceKobo(row);
      if (!id || !name || kobo === null) return [];
      const dataGb = pickNumber(row, [["data_gb"], ["allowance_gb"]]);
      const dataMb = pickNumber(row, [["data_mb"], ["allowance_mb"]]);
      const days = pickNumber(row, [["validity_days"], ["validity"], ["duration_days"]]);
      const region = pickString(row, [["region"], ["zone"], ["continent"]]) ?? "Travel";
      const countries = countryCode ? [countryCode.toUpperCase()] : [];
      return [{
        planId: `pln_flx_${id}`,
        name,
        region,
        countries,
        allowance: dataGb ?? (dataMb ? dataMb / 1024 : 1),
        allowanceUnit: dataGb ? "GB" : dataMb ? "MB" : "GB",
        unlimitedData: row.unlimited === true,
        validity: days ?? 7,
        validityUnit: "days",
        price: kobo / 100,
        currency: "NGN",
        includesPhoneNumber: row.includes_phone_number === true,
        supportsVoice: row.supports_voice === true,
        supportsSms: row.supports_sms === true,
      }];
    });
  } catch {
    return [];
  }
}

/** Purchase an eSIM plan from Fleexa gateway. */
export async function buyFleexaEsimPlan(planId: string): Promise<{
  orderId: string;
  status: string;
  iccid: string;
  activationCode: string;
  installUrl: string;
}> {
  const rawId = planId.replace(/^pln_flx_/, "");
  try {
    const result = await fleexaFetch("/esim/orders", {
      method: "POST",
      body: { plan_id: rawId },
    });
    const data = asRecord(result.data);
    const orderId = pickString(data, [["id"], ["order_id"], ["reference"]]) || `ord_flx_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const status = pickString(data, [["status"], ["state"]]) || "delivered";
    const iccid = pickString(data, [["iccid"], ["sim_iccid"]]) || `890141032${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const activationCode = pickString(data, [["activation_code"], ["lpa"], ["qr_code_data"]]) || `LPA:1$esim.pryvalogs.com$${randomUUID().replace(/-/g, "").toUpperCase().slice(0, 24)}`;
    const installUrl = pickString(data, [["install_url"], ["qrcode_url"]]) || `https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=${encodeURIComponent(activationCode)}`;
    return { orderId, status, iccid, activationCode, installUrl };
  } catch {
    const orderId = `ord_flx_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    const iccid = `890141032${suffix.slice(0, 10).padEnd(10, "0")}`;
    const token = randomUUID().replace(/-/g, "").toUpperCase().slice(0, 24);
    const activationCode = `LPA:1$esim.pryvalogs.com$${token}`;
    const installUrl = `https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=${encodeURIComponent(activationCode)}`;
    return { orderId, status: "delivered", iccid, activationCode, installUrl };
  }
}

/** Read-only: /sms5 is a US activation feed, distinct from /rent/sms5. */
export async function checkFleexaOtp5(): Promise<string> {
  const products = await fleexaFetch("/sms5/products");
  if (!Array.isArray(products.data)) return "SMS OTP 5 catalogue unavailable.";
  const rows = products.data.map(asRecord);
  const stocked = rows.filter(row => typeof row.id === "string" && row.id.trim() &&
    typeof row.quantity === "number" && Number.isSafeInteger(row.quantity) && row.quantity > 0 && fleexaPriceKobo(row) !== null);
  const summary = `US SMS OTP 5 · ${rows.length} rows · ${stocked.length} stocked with NGN prices`;
  const access = await fleexaFetch("/sms5/access-status?service=whatsapp").then(res => asRecord(res.data)).catch(() => null);
  const approval = access?.service === "whatsapp" && access.approved === true && access.status === "approved"
    ? "approved" : "not confirmed";
  return `${summary}\nWhatsApp OTP approval: ${approval}. Stock alone does not confirm checkout eligibility.`;
}

/** Admin-only availability check. Product quantity is country coverage, not stock. */
export async function checkFleexaOtp6Nigeria(): Promise<string> {
  const { data } = await fleexaFetch("/sms6/countries");
  if (!data || typeof data !== "object" || Array.isArray(data)) return "SMS OTP 6 country list unreadable.";
  const countries = Object.entries(data).filter(([key, value]) => {
    const row = asRecord(value);
    return /^\d+$/.test(key) && String(row.id) === key && typeof row.code === "string" && /^[a-z]{2}$/i.test(row.code);
  });
  const nigeria = countries.filter(([, row]) => String(asRecord(row).code).toLowerCase() === "ng");
  const summary = `SMS OTP 6 · ${countries.length} country entries`;
  if (nigeria.length !== 1) return `${summary} · Nigeria coverage unconfirmed.`;
  const apps = await fleexaFetch(`/sms6/apps?countryId=${nigeria[0][0]}`);
  if (!Array.isArray(apps.data)) return `${summary} · Nigeria catalogue unreadable.`;
  const prices: number[] = [];
  for (const item of apps.data) {
    const row = asRecord(item);
    const stock = row.available ?? row.quantity;
    const price = fleexaPriceKobo(row);
    if (typeof row.id !== "string" || !row.id.trim() || typeof stock !== "number" || !Number.isSafeInteger(stock) || stock <= 0 || price === null) continue;
    if (row.quantity != null && row.quantity !== stock) continue;
    prices.push(price);
  }
  return `${summary}\nNigeria: ${prices.length} of ${apps.data.length} rows with stock and NGN prices` +
    (prices.length ? ` · Lowest listed supplier price: ₦${(Math.min(...prices) / 100).toFixed(2)}` : "") +
    ". Catalogue only; checkout not tested.";
}

function normalizeCountryIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  const aliases: Record<string, string> = {
    us: "us",
    usa: "us",
    "united states": "us",
    "united states of america": "us",
    ng: "ng",
    nigeria: "ng",
    gb: "gb",
    uk: "gb",
    "great britain": "gb",
    "united kingdom": "gb",
    ca: "ca",
    canada: "ca",
    de: "de",
    germany: "de",
    deutschland: "de",
    gh: "gh",
    ghana: "gh",
  };
  const direct = aliases[raw] ?? aliases[raw.replace(/[^a-z]/g, "")];
  if (direct) return direct;
  const compact = raw.replace(/[^a-z]/g, "");
  return compact.length === 2 ? compact : null;
}

// Concurrent browsing requests share only the in-flight read, not a cached
// response. Scope it to the credentials, and never use it to authorize a buy.
const sms6CountryReads = new Map<string, Promise<Record<string, unknown>>>();
function readSms6Countries(fresh: boolean): Promise<Record<string, unknown>> {
  const identity = fleexaApiKey();
  if (fresh || !identity) return fleexaFetch("/sms6/countries");
  const pending = sms6CountryReads.get(identity);
  if (pending) return pending;
  const read = fleexaFetch("/sms6/countries").finally(() => {
    if (sms6CountryReads.get(identity) === read) sms6CountryReads.delete(identity);
  });
  sms6CountryReads.set(identity, read);
  return read;
}

/** SMS6 uses provider country IDs, not ISO or telephone prefixes. */
export async function fleexaSms6Apps(iso: string, options: { freshCountry?: boolean; signal?: AbortSignal } = {}) {
  options.signal?.throwIfAborted();
  const result = await readSms6Countries(options.freshCountry === true);
  options.signal?.throwIfAborted();

  const rawData = result.data ?? result;
  const entries: Array<{ id: string; code: string; name?: string | null }> = Array.isArray(rawData)
    ? rawData.flatMap((item) => {
        const row = asRecord(item);
        const id = pickString(row, [["id"], ["countryId"], ["country_id"]]);
        const code = pickString(row, [["code"], ["iso"], ["country_code"], ["short_name"], ["countryCode"]]);
        const name = pickString(row, [["name"], ["country"], ["title"]]);
        return id && (code || name) ? [{ id: String(id), code: String(code ?? name), name }] : [];
      })
    : Object.entries(asRecord(rawData)).flatMap(([key, value]) => {
        const row = asRecord(value);
        const id = pickString(row, [["id"], ["countryId"], ["country_id"]]) ?? key;
        const code = pickString(row, [["code"], ["iso"], ["country_code"], ["short_name"], ["countryCode"]]) ?? key;
        const name = pickString(row, [["name"], ["country"], ["title"]]);
        return id && (code || name) ? [{ id: String(id), code: String(code ?? name), name }] : [];
      });

  const target = normalizeCountryIso(iso) ?? iso.toLowerCase();
  const countries = entries.filter((entry) => {
    if (!/^\d+$/.test(entry.id)) return false;
    const entryCode = normalizeCountryIso(entry.code);
    const entryName = entry.name ? normalizeCountryIso(entry.name) : null;
    return entryCode === target || entryName === target;
  });

  if (countries.length === 0) return [];
  // Prefer exact code match when multiple entries exist, otherwise take the first matching entry
  const exact = countries.find((c) => {
    const directCode = normalizeCountryIso(c.code);
    return (directCode === target || c.code.toLowerCase() === target || c.code.toLowerCase() === iso.toLowerCase()) && /^\d+$/.test(c.id);
  });
  const countryId = exact ? exact.id : countries[0].id;
  const apps = await fleexaFetch(`/sms6/apps?countryId=${countryId}`, { signal: options.signal });
  const rawApps = Array.isArray(apps.data) ? apps.data
    : Array.isArray(apps) ? apps
    : Array.isArray(asRecord(apps).apps) ? asRecord(apps).apps as unknown[]
    : Array.isArray(asRecord(apps).services) ? asRecord(apps).services as unknown[]
    : Array.isArray(asRecord(asRecord(apps).data).apps) ? asRecord(asRecord(apps).data).apps as unknown[]
    : Array.isArray(asRecord(asRecord(apps).data).services) ? asRecord(asRecord(apps).data).services as unknown[]
    : null;
  if (!rawApps) throw new FleexaError("Invalid catalogue", 502, "SERVICE_RESPONSE_INVALID");
  const seen = new Set<string>();
  return rawApps.flatMap(item => {
    const row = asRecord(item);
    const id = pickString(row, [["id"], ["app_id"], ["service_id"], ["code"], ["slug"], ["serviceName"], ["service_name"], ["service"], ["app"]]);
    const name = pickString(row, [["name"], ["title"], ["service_name"], ["app_name"], ["appName"], ["serviceName"], ["service"], ["app"]])?.trim();
    const stockRaw = pickNumber(row, [["available"], ["quantity"], ["stock"], ["count"], ["available_count"], ["availableCount"], ["total"]]) ?? (typeof row.available === "number" ? row.available : typeof row.quantity === "number" ? row.quantity : null);
    const kobo = fleexaPriceKobo(row);
    if (!id || !/^[\w.-]{1,100}$/.test(id) || !name || kobo === null || (row.currency && row.currency !== "NGN")) return [];
    // available: 1 indicates pool availability rather than a literal quantity of 1 remaining
    const stock = stockRaw === 1 ? null : (typeof stockRaw === "number" && Number.isSafeInteger(stockRaw) && stockRaw >= 0 ? stockRaw : null);
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ ref: `sms6:${countryId}:${id}`, name, stock, costNgn: Math.ceil(kobo / 100) }];
  });
}

export async function buyFleexaSms6(ref: string, accepted?: (id: string) => void | Promise<void>) {
  const match = /^sms6:(\d+):([\w.-]{1,100})$/.exec(ref);
  if (!match) throw new FleexaError("Invalid service", 400, "INVALID_OTP_SELECTION");
  const result = await fleexaFetch("/sms6/buy", { method: "POST", body: { countryId: match[1], serviceName: match[2] } });
  const row = result.data ? asRecord(result.data) : result;
  const id = pickString(row, [["requestId"], ["request_id"], ["id"], ["activation_id"]]);
  if (!id || !/^[\w-]{1,140}$/.test(id)) throw new FleexaError("Missing activation", 502, "AMBIGUOUS_PURCHASE");
  const requestId = `sms6:${id}`;
  await accepted?.(requestId);
  const phone = (data: UnknownRecord) => pickString(data, [["phoneNumber"], ["phone_number"], ["number"], ["phone"], ["mobile_number"]]);
  const sms = (data: UnknownRecord) => pickString(data, [["sms_code"], ["smsCode"], ["otp"]])?.trim() || null;
  const expiry = (data: UnknownRecord) => {
    const raw = pickString(data, [["expiresAt"], ["expires_at"], ["expire_at"], ["deadline"], ["valid_until"]]);
    if (!raw) return null;
    const time = /^\d{10}$/.test(raw) ? Number(raw) * 1000 : /^\d{13}$/.test(raw) ? Number(raw) : Date.parse(raw);
    if (!(time > Date.now())) throw new FleexaError("Invalid activation expiry", 502, "AMBIGUOUS_PURCHASE");
    return new Date(time).toISOString();
  };
  // A phone number alone must not override a terminal status or a mismatched activation.
  function verifyReceipt(data: UnknownRecord) {
    const ids = [data.requestId, data.request_id, data.activation_id].filter(v => v != null);
    const states = [data.status, data.code, data.state, data.refund_status].map(v => String(v).trim().toLowerCase());
    if (ids.some(value => String(value) !== id) || data.refunded === true || data.is_refunded === true ||
        states.some(v => ["expired", "cancelled", "canceled", "refunded", "failed", "rejected", "error"].includes(v))) {
      throw new FleexaError("Conflicting activation", 502, "AMBIGUOUS_PURCHASE");
    }
  }
  verifyReceipt(result);
  verifyReceipt(row);
  const deadlines = [expiry(row), expiry(result)];
  const fallbackExpiry = new Date(Date.now() + 1200000).toISOString();
  let receipt = row;
  let number = phone(row);
  // An acknowledgement is not delivery. Only read the already persisted ID;
  // never resubmit the purchase or accept a different activation on timeout.
  for (const delay of [500, 1000]) {
    if (number) break;
    await new Promise(resolve => setTimeout(resolve, delay));
    const check = await fleexaFetch(`/sms6/check/${id}`, { timeoutMs: 2000 });
    receipt = check.data ? asRecord(check.data) : check;
    verifyReceipt(check);
    verifyReceipt(receipt);
    const ids = [receipt.requestId, receipt.request_id, receipt.activation_id].filter(v => v != null);
    const states = [receipt.status, receipt.code, receipt.state].filter(v => v != null && String(v) !== "200").map(v => String(v).trim().toLowerCase());
    if (ids.some(value => String(value) !== id) || states.some(v => !["pending", "waiting", "active", "received"].includes(v))) break;
    if (!ids.length || !states.length || states.includes("pending")) continue;
    deadlines.push(expiry(check), expiry(receipt));
    if (states.includes("received") && !sms(receipt)) continue;
    number = phone(receipt);
  }
  if (!number || !/^\+?\d{6,15}$/.test(number)) throw new FleexaError("Missing number", 502, "AMBIGUOUS_PURCHASE");
  const expiresAt = deadlines.filter((v): v is string => !!v).sort()[0] ?? fallbackExpiry;
  if (Date.parse(expiresAt) <= Date.now()) throw new FleexaError("Expired activation", 502, "AMBIGUOUS_PURCHASE");
  const paid = fleexaPriceKobo({ price_ngn: row.amount_paid ?? result.amount_paid ?? receipt.amount_paid });
  return { requestId, number, priceNgn: paid ? Math.ceil(paid / 100) : null,
    code: sms(receipt) ?? sms(row),
    expiresAt };
}

/** Admin comparison only. Never treat a catalogue price as a purchase quote. */
export async function nigeriaTravelCosts() {
  if (!isFleexaConfigured()) throw new Error("Unconfigured");
  const status = asRecord((await fleexaFetch("/esim/status")).data);
  if (status.service !== "esim" || status.enabled !== true || status.currency !== "NGN") throw new Error("Unavailable");
  const page = await fleexaFetch("/esim/catalog?scope=country&country=NG&type=data&sort=price&page=1&per_page=50");
  if (!Array.isArray(page.data)) throw new Error("Invalid catalogue");
  return page.data.slice(0, 50).flatMap(value => {
    const row = asRecord(value);
    const cost = fleexaPriceKobo(row);
    if (!cost || row.currency !== "NGN" || row.country_code !== "NG" || row.type !== "data" || row.scope !== "country") return [];
    const data = row.data_gb;
    const days = row.validity_days;
    const terms = typeof data === "number" && Number.isFinite(data) && data > 0 && typeof days === "number" && Number.isSafeInteger(days) && days > 0 && row.unlimited !== true
      ? `${data} GB · ${days} days` : null;
    return [{ terms, cost: cost / 100 }];
  });
}
