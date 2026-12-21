/**
 * AccsZone marketplace client — SERVER ONLY.
 *
 * Contract: https://accszone.com/api-docs
 * Base URL:  https://accszone.com/api/v1
 * Auth:      X-API-Key header
 *
 * Rules baked in from the docs:
 *  - Money arrives as strings ("5.00"). We never do float arithmetic on them;
 *    `usdCents()` converts to integer cents first.
 *  - Branch on `success` / `error_code`, never on `message` wording.
 *  - Catalogue endpoints are limited to 15 req/min per ACCOUNT (shared across keys).
 *    Categories/subcategories are cached here because they change rarely.
 *  - A purchase carries a stable `client_reference` UUID for reconciliation.
 *    Only replay transport failures with the identical purchase reference.
 *  - `X-Request-Id` is logged so support can trace a bad call.
 *
 * This module must never be imported into a client component: it reads a secret
 * and leaks the supplier name into any bundle that includes it.
 */

import "server-only";
import { createRateLimiter, holdRateLimit } from "@/lib/platform/rate-limit";
import { readSharedSnapshot } from "@/lib/platform/shared-snapshot";

const promoKey = "accszone:promo:validate";
const promoLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });
const accountKey = "accszone:account:reads";
const accountLimit = createRateLimiter({ windowMs: 60000, maxRequests: 120 });
const catalogueKey = "accszone:catalogue:all";
const catalogueLimit = createRateLimiter({ windowMs: 60000, maxRequests: 15 });
import { logger } from "@/lib/platform/logger";
import { ProviderError } from "@/lib/providers/types";

const BASE_URL = process.env.ACCSZONE_API_URL || "https://accszone.com/api/v1";
const API_KEY = process.env.ACCSZONE_API_KEY?.trim() ?? "";
const DEFAULT_TIMEOUT_MS = 20_000;

export type AccsZoneRef = { id: number; title: string; slug: string };

export type AccsZoneListing = {
  id: number;
  title: string;
  slug: string;
  /** USD as a string, e.g. "0.44" */
  price: string;
  description?: string;
  available_stock: number;
  sold: number;
  sort_key: number;
  category: AccsZoneRef | null;
  subcategory: AccsZoneRef | null;
};

export type AccsZonePurchase = {
  order_id: number;
  listing: string;
  quantity: number;
  amount: string;
  discount: string;
  new_balance: string;
  accounts: string[];
  purchased_at: string;
  replayed?: boolean;
};

export type AccsZoneMeta = {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
};

/** Error carrying the machine-readable code so callers can map it to a user message. */
const purchaseRefusals = new Map<string, number>([
  ["insufficient_stock", 400], ["insufficient_accounts", 400], ["insufficient_balance", 400],
  ["promo_invalid", 400], ["listing_unavailable", 404], ["client_reference_conflict", 409],
  ["validation_failed", 422], ["promo_attempts_exceeded", 429], ["too_many_invalid_keys", 429],
  ["internal_error", 500],
]);

export class AccsZoneError extends ProviderError {
  confirmedRefusal = false;
  readonly retryAfterSeconds?: number;
  readonly requestId?: string;

  constructor(
    message: string,
    code: string,
    status: number,
    retryAfterSeconds?: number,
    requestId?: string,
  ) {
    super(message, { provider: "accszone", status, code });
    this.name = "AccsZoneError";
    this.retryAfterSeconds = retryAfterSeconds;
    this.requestId = requestId;
  }
}

export function isAccsZoneConfigured(): boolean {
  return API_KEY.length > 0;
}

/** Parse a USD string ("0.44") into integer cents (44). */
export function usdCents(value: string | number): number {
  const raw = typeof value === "number" ? value.toFixed(2) : value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw new AccsZoneError(`Unparseable money value: ${raw}`, "bad_money_value", 502);
  const [, sign, whole, frac = ""] = match;
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return sign === "-" ? -cents : cents;
}

type FetchOptions = {
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
  timeoutMs?: number;
};

async function request<T>(path: string, options: FetchOptions = {}): Promise<{ data: T; meta?: AccsZoneMeta }> {
  if (!isAccsZoneConfigured()) {
    throw new AccsZoneError("Marketplace is not configured", "not_configured", 503);
  }

  const catalogue = /^\/(categories|listings)(?:[/?]|$)/.test(path);
  const accountRead = path.startsWith("/orders") || path === "/user/balance" || path === "/user/profile";
  const promo = path === "/promo/validate";
  const bucket = catalogue ? catalogueKey : accountRead ? accountKey : promo ? promoKey : null;
  if (bucket) {
    const budget = await (catalogue ? catalogueLimit : promo ? promoLimit : accountLimit)(bucket);
    if (budget.unavailable) throw new AccsZoneError("Limit unavailable", "unavailable", 503);
    if (!budget.allowed) throw new AccsZoneError("Marketplace read temporarily unavailable", "rate_limited", 429,
      Math.max(1, Math.ceil((budget.resetTime - Date.now()) / 1000)));
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "X-API-Key": API_KEY,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    clearTimeout(timeout);
    // A timeout on /purchase is ambiguous: preserve the order for review.
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new AccsZoneError(
      aborted ? "Marketplace timed out" : "Marketplace unreachable",
      aborted ? "timeout" : "network_error",
      504,
    );
  } finally {
    clearTimeout(timeout);
  }

  const requestId = response.headers.get("x-request-id") ?? undefined;
  const retryAfterHeader = response.headers.get("retry-after");
  const seconds = Number(retryAfterHeader);
  let retryAfterSeconds = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;

  if (bucket && response.status === 429 && (!promo || retryAfterSeconds)) {
    await holdRateLimit(bucket, retryAfterSeconds ?? 60);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AccsZoneError("Marketplace returned a malformed response", "bad_response", response.status, retryAfterSeconds, requestId);
  }

  const envelope = payload as { success?: boolean; data?: unknown; meta?: AccsZoneMeta; retry_after?: number; error_code?: string; message?: string };

  // The supplier counts rejected codes across its website and purchases too.
  // Hold validations only: a normal purchase must not inherit a promo cooldown.
  if (response.status === 429 && ((promo && !retryAfterSeconds) || (path === "/purchase" && envelope?.error_code === "promo_attempts_exceeded"))) {
    const bodyWait = Number(envelope?.retry_after);
    retryAfterSeconds ??= Number.isSafeInteger(bodyWait) && bodyWait > 0 ? bodyWait : 60;
    await holdRateLimit(promoKey, retryAfterSeconds);
  }
  if (path === "/purchase" && response.ok && (envelope?.success !== true || ![200, 201].includes(response.status))) {
    throw new AccsZoneError("Unconfirmed purchase", "bad_response", 502);
  }
  if (!response.ok || envelope.success === false) {
    const code = envelope.error_code ?? (response.status === 401 || response.status === 403 ? "auth_failed" : "unknown_error");
    logger.warn("Marketplace request failed", {
      path,
      status: response.status,
      code,
      requestId,
      retryAfterSeconds,
    });
    const failure = new AccsZoneError(
      envelope.message ?? "Marketplace request failed",
      code,
      response.status,
      retryAfterSeconds,
      requestId,
    );
    failure.confirmedRefusal = path === "/purchase" && envelope.success === false && envelope.data == null &&
      purchaseRefusals.get(code) === response.status;
    throw failure;
  }

  return { data: envelope.data as T, meta: envelope.meta };
}

const PAGE_SIZE = 100;
const TREE_TTL = 30 * 60_000;
function refs(rows: AccsZoneRef[], meta: AccsZoneMeta | undefined, page: number) {
  if (!Array.isArray(rows) || !meta || meta.current_page !== page || !Number.isSafeInteger(meta.last_page) ||
      meta.last_page < page || !Number.isSafeInteger(meta.total) || meta.total < 0 ||
      rows.some(row => !row || !Number.isSafeInteger(row.id) || row.id <= 0 || typeof row.title !== "string" || typeof row.slug !== "string")) {
    throw new AccsZoneError("Invalid category page", "bad_response", 502);
  }
  return { rows: rows.map(({ id, title, slug }) => ({ id, title, slug })), meta };
}

export async function listCategories(page = 1) {
  const { data, meta } = await request<AccsZoneRef[]>(`/categories?page=${page}&per_page=${PAGE_SIZE}`);
  const result = refs(data, meta, page);
  return { categories: result.rows, meta: result.meta };
}

export async function listSubcategories(categoryId: number, page = 1) {
  const { data, meta } = await request<{ category: Pick<AccsZoneRef, "id" | "title">; subcategories: AccsZoneRef[] }>(
    `/categories/${categoryId}/subcategories?page=${page}&per_page=${PAGE_SIZE}`);
  if (data?.category?.id !== categoryId) throw new AccsZoneError("Wrong category", "bad_response", 502);
  const result = refs(data.subcategories, meta, page);
  return { category: { id: categoryId, title: data.category.title }, subcategories: result.rows, meta: result.meta };
}

export function categorySnapshot(categoryId?: number) {
  return readSharedSnapshot<AccsZoneRef[]>({
    key: `accounts:tree:v1:${categoryId ?? "root"}`, ttlMs: TREE_TTL, coolColdFailure: true,
    refresh: async () => {
      const rows = new Map<number, AccsZoneRef>();
      for (let page = 1; page <= 15; page++) {
        const result = categoryId === undefined ? await listCategories(page) : await listSubcategories(categoryId, page);
        for (const row of "categories" in result ? result.categories : result.subcategories) rows.set(row.id, row);
        if (page === result.meta.last_page) {
          if (rows.size !== result.meta.total) break;
          return { value: [...rows.values()], checkedAt: new Date().toISOString() };
        }
      }
      throw new AccsZoneError("Incomplete category tree", "bad_response", 502);
    },
  });
}
export async function listAllCategories() { return (await categorySnapshot()).value; }
export async function listAllSubcategories(categoryId: number) { return (await categorySnapshot(categoryId)).value; }

export type ListingQuery = {
  includeDescription?: boolean;
  categoryId?: number;
  subcategoryId?: number;
  search?: string;
  /** sort_key | total_price | available_stock | title */
  sort?: "sort_key" | "total_price" | "available_stock" | "title";
  direction?: "asc" | "desc";
  page?: number;
};

/**
 * Live inventory. Not cached: stock and price move, and `/purchase` is the
 * authority anyway.
 */
export async function listListings(query: ListingQuery = {}): Promise<{ listings: AccsZoneListing[]; meta: AccsZoneMeta }> {
  const params = new URLSearchParams();
  if (query.categoryId) params.set("category_id", String(query.categoryId));
  if (query.subcategoryId) params.set("subcategory_id", String(query.subcategoryId));
  if (query.search) params.set("search", query.search);
  if (query.sort) params.set("sort", query.sort);
  if (query.direction) params.set("direction", query.direction);
  params.set("per_page", String(PAGE_SIZE));
  if (query.includeDescription) params.set("include", "description");
  params.set("page", String(query.page ?? 1));

  const { data, meta } = await request<AccsZoneListing[]>(`/listings?${params.toString()}`);
  // Do not mistake a truncated or unpaginated response for the entire feed.
  if (!Array.isArray(data) || !meta || meta.current_page !== (query.page ?? 1) ||
      !Number.isSafeInteger(meta.total) || meta.total < 0 ||
      !Number.isSafeInteger(meta.per_page) || meta.per_page < 1 || meta.per_page > PAGE_SIZE ||
      meta.last_page !== Math.max(1, Math.ceil(meta.total / meta.per_page)) ||
      data.length !== Math.min(meta.per_page, Math.max(0, meta.total - (meta.current_page - 1) * meta.per_page))) {
    throw new AccsZoneError("Incomplete listing page", "bad_response", 502);
  }
  return { listings: data, meta };
}

export async function getListing(slug: string): Promise<AccsZoneListing & { description?: string }> {
  const { data } = await request<AccsZoneListing & { description?: string }>(`/listings/${encodeURIComponent(slug)}`);
  return data;
}

/**
 * One bounded transport retry, never a fresh reference or a changed basket.
 */
export async function purchaseAccounts(input: {
  listingId: number;
  quantity: number;
  clientReference: string;
  promoCode?: string;
}): Promise<AccsZonePurchase> {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.clientReference)) {
    throw new AccsZoneError("Invalid purchase reference", "bad_reference", 400);
  }
  const send = () => request<AccsZonePurchase>("/purchase", {
    timeoutMs: 12_000,
    method: "POST",
    body: {
      ad_id: input.listingId,
      quantity: input.quantity,
      client_reference: input.clientReference,
      ...(input.promoCode ? { promo_code: input.promoCode } : {}),
    },
  });
  const { data } = await send().catch(error => {
    if (!(error instanceof AccsZoneError) || !["timeout", "network_error"].includes(error.code)) throw error;
    // A refusal on replay cannot settle the original transport failure.
    return send().catch(() => { throw error; });
  });
  if (!data || data.quantity !== input.quantity || !Array.isArray(data.accounts) || data.accounts.length > input.quantity) {
    throw new AccsZoneError("Invalid purchase receipt", "bad_response", 502);
  }
  // Refunded/replaced entries are placeholders, not deliverable credentials.
  // Leave every other string untouched, including whitespace and extra fields.
  return { ...data, accounts: data.accounts.filter(item => typeof item === "string" && item.trim() && item.trim() !== "********") };
}

// History has a date only, uses id (not order_id), and retains the original
// positive amount on refunds. Never infer a refund from the amount.
export type AccsZoneOrder = {
  id: number; listing: string; category: string | null; subcategory: string | null;
  quantity: number; amount: string; discount: string; is_refund: boolean; purchased_at: string;
};

function invalidOrder(): never {
  throw new AccsZoneError("Invalid order response", "bad_response", 502);
}

function orderSummary(row: AccsZoneOrder): AccsZoneOrder {
  if (!row || !Number.isSafeInteger(row.id) || row.id < 1 || !Number.isSafeInteger(row.quantity) || row.quantity < 1 ||
      typeof row.is_refund !== "boolean" || typeof row.listing !== "string" ||
      ![row.category, row.subcategory].every(name => name === null || typeof name === "string") ||
      ![row.amount, row.discount].every(value => typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)) ||
      typeof row.purchased_at !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.purchased_at)) invalidOrder();
  const { id, listing, category, subcategory, quantity, amount, discount, is_refund, purchased_at } = row;
  return { id, listing, category, subcategory, quantity, amount, discount, is_refund, purchased_at };
}

export async function listOrders(page = 1) {
  if (!Number.isSafeInteger(page) || page < 1) throw new RangeError("Invalid order page");
  const { data, meta } = await request<AccsZoneOrder[]>(`/orders?per_page=50&page=${page}`);
  if (!Array.isArray(data) || !meta || meta.current_page !== page || !Number.isSafeInteger(meta.total) || meta.total < 0 ||
      !Number.isSafeInteger(meta.per_page) || meta.per_page < 1 || meta.per_page > 50 ||
      meta.last_page !== Math.max(1, Math.ceil(meta.total / meta.per_page)) || data.length > meta.per_page) invalidOrder();
  return { orders: data.map(orderSummary), meta };
}

/** Read-only reconciliation: retain positions but never treat revoked entries as delivered. */
export async function getOrder(orderId: number) {
  if (!Number.isSafeInteger(orderId) || orderId < 1) throw new RangeError("Invalid order ID");
  const { data } = await request<AccsZoneOrder & { accounts: string[] }>(`/orders/${orderId}`);
  const summary = orderSummary(data);
  if (summary.id !== orderId || !Array.isArray(data.accounts) || data.accounts.length !== summary.quantity) invalidOrder();
  const accounts = data.accounts.map(item => {
    if (typeof item !== "string" || !item.trim()) invalidOrder();
    return summary.is_refund || item.trim() === "********" ? null : item;
  });
  return { ...summary, accounts };
}

export async function getBalance(): Promise<string> {
  const { data } = await request<{ balance: string }>("/user/balance");
  if (typeof data?.balance !== "string" || !/^\d{1,9}(?:\.\d{1,6})?$/.test(data.balance)) {
    throw new AccsZoneError("Balance unavailable", "bad_response", 502);
  }
  return data.balance;
}

/** Returns a discount preview. Invalid codes throw with code `promo_invalid`. */
export async function validatePromo(code: string, amount: number): Promise<{ discount: string; final_amount: string }> {
  if (!code.trim() || !Number.isFinite(amount) || amount < 0.01 || !Number.isSafeInteger(Math.round(amount * 100)) || Number(amount.toFixed(2)) !== amount) {
    throw new AccsZoneError("Invalid promo subtotal", "invalid_subtotal", 400);
  }
  const { data } = await request<{ valid: boolean; original_amount: string; discount: string; final_amount: string }>(
    "/promo/validate",
    { method: "POST", body: { code, amount } },
  );
  const values = [data?.original_amount, data?.discount, data?.final_amount];
  if (data?.valid !== true || !values.every(value => typeof value === "string" && /^\d+(?:\.\d{1,2})?$/.test(value))) {
    throw new AccsZoneError("Invalid promo response", "bad_response", 502);
  }
  const [original, discount, final] = values.map(usdCents);
  if (original !== usdCents(amount) || discount + final !== original) {
    throw new AccsZoneError("Inconsistent promo totals", "bad_response", 502);
  }
  return { discount: data.discount, final_amount: data.final_amount };
}
