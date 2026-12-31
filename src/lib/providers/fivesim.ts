import "server-only";

import { ProviderError } from "@/lib/providers/types";
import { readJsonWithLimit } from "@/lib/platform/request-body";
import { logger } from "@/lib/platform/logger";
import { supplierAmountWithRates, supplierNgnRates } from "@/lib/payments/supplier-currency";

const DEFAULT_BASE_URL = "https://5sim.net/v1";
const REQUEST_TIMEOUT_MS = 20_000;

export class FiveSimError extends ProviderError {
  constructor(message: string, status = 502, code = "FIVESIM_ERROR") {
    super(message, { provider: "fivesim", status, code });
    this.name = "FiveSimError";
  }
}

export function fiveSimApiKey(): string | null {
  const key = process.env.FIVESIM_API_KEY?.trim() || process.env.FIVE_SIM_API_KEY?.trim() || process.env["5SIM_API_KEY"]?.trim();
  return key ? key : null;
}

export function isFiveSimConfigured(): boolean {
  return fiveSimApiKey() !== null;
}

function baseUrl(): string {
  const custom = process.env.FIVESIM_BASE_URL?.trim();
  if (custom) {
    try {
      const parsed = new URL(custom);
      if (parsed.protocol === "https:") return parsed.origin + parsed.pathname.replace(/\/+$/, "");
    } catch {
      // Fallback to default
    }
  }
  return DEFAULT_BASE_URL;
}

export type FiveSimProfile = {
  id: number;
  email: string;
  balance: number;
  rating: number;
  defaultCountry?: string;
  defaultOperator?: string;
  frozenBalance?: number;
};

export type FiveSimProduct = {
  name: string;
  category: string;
  quantity: number;
  priceRub: number;
  costNgn: number | null;
};

export type FiveSimOrder = {
  id: number;
  phone: string;
  operator: string;
  product: string;
  priceRub: number;
  status: "PENDING" | "RECEIVED" | "FINISHED" | "CANCELED" | "TIMEOUT" | "BANNED";
  expiresAt: string | null;
  sms: Array<{
    id: number;
    createdAt: string;
    sender: string;
    text: string;
    code: string | null;
  }>;
  country: string;
  createdAt: string;
};

async function fiveSimFetch(
  path: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<unknown> {
  const key = fiveSimApiKey();
  if (!key) throw new FiveSimError("FIVESIM_API_KEY is not configured", 503, "NO_API_KEY");

  const base = baseUrl();
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
      },
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS)])
        : AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    throw new FiveSimError(
      isTimeout ? "5SIM took too long to respond" : "Could not reach 5SIM",
      502,
      "UPSTREAM_UNREACHABLE",
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new FiveSimError("5SIM access denied: check API key", 502, "INVALID_API_KEY");
    }
    if (response.status === 429) {
      throw new FiveSimError("5SIM rate limit reached", 429, "RATE_LIMITED");
    }
    const text = await response.text().catch(() => "");
    if (response.status === 400 && (text.includes("no balance") || text.includes("not enough user balance") || text.includes("low balance"))) {
      throw new FiveSimError("5SIM account balance is insufficient", 402, "INSUFFICIENT_BALANCE");
    }
    if (response.status === 400 && (text.includes("no free phones") || text.includes("out of stock") || text.includes("no product"))) {
      throw new FiveSimError("5SIM product out of stock", 503, "SERVICE_UNAVAILABLE");
    }
    throw new FiveSimError(`5SIM request failed with status ${response.status}`, 502, "UPSTREAM_ERROR");
  }

  try {
    const json = await readJsonWithLimit(response, 2_097_152);
    if (typeof json === "string") {
      if (json.includes("no free phones") || json.includes("out of stock") || json.includes("no product")) {
        throw new FiveSimError("5SIM product out of stock", 503, "SERVICE_UNAVAILABLE");
      }
      if (json.includes("not enough user balance")) {
        throw new FiveSimError("5SIM account balance is insufficient", 402, "INSUFFICIENT_BALANCE");
      }
    }
    return json;
  } catch (err) {
    if (err instanceof FiveSimError) throw err;
    throw new FiveSimError("Invalid JSON from 5SIM", 502, "INVALID_RESPONSE");
  }
}

/** Read 5SIM account profile and balance */
export async function getFiveSimProfile(): Promise<FiveSimProfile> {
  const data = await fiveSimFetch("/user/profile");
  if (!data || typeof data !== "object") {
    throw new FiveSimError("Invalid profile response from 5SIM", 502, "INVALID_RESPONSE");
  }
  const record = data as Record<string, unknown>;
  const defaultCountry = typeof record.default_country === "string"
    ? record.default_country
    : typeof record.default_country === "object" && record.default_country && "name" in record.default_country
    ? String((record.default_country as { name?: unknown }).name)
    : undefined;
  const defaultOperator = typeof record.default_operator === "string"
    ? record.default_operator
    : typeof record.default_operator === "object" && record.default_operator && "name" in record.default_operator
    ? String((record.default_operator as { name?: unknown }).name)
    : undefined;

  return {
    id: typeof record.id === "number" ? record.id : 0,
    email: typeof record.email === "string" ? record.email : "",
    balance: typeof record.balance === "number" ? record.balance : 0,
    rating: typeof record.rating === "number" ? record.rating : 0,
    defaultCountry,
    defaultOperator,
    frozenBalance: typeof record.frozen_balance === "number" ? record.frozen_balance : 0,
  };
}

/** Map of country ISO codes to 5SIM country slugs */
const ISO_TO_5SIM_COUNTRY: Record<string, string> = {
  ng: "nigeria",
  us: "usa",
  gb: "england",
  uk: "england",
  ca: "canada",
  de: "germany",
  fr: "france",
  ru: "russia",
  ua: "ukraine",
  kz: "kazakhstan",
  cn: "china",
  ph: "philippines",
  id: "indonesia",
  my: "malaysia",
  vn: "vietnam",
  br: "brazil",
  eg: "egypt",
  in: "india",
  ke: "kenya",
  gh: "ghana",
  za: "southafrica",
  nl: "netherlands",
  pl: "poland",
  es: "spain",
  it: "italy",
  tr: "turkey",
  mx: "mexico",
  co: "colombia",
  ar: "argentina",
};

export function toFiveSimCountry(iso: string): string {
  const code = iso.trim().toLowerCase();
  return ISO_TO_5SIM_COUNTRY[code] ?? code;
}

/** Fetch live 5SIM product prices and stock for a country */
export async function listFiveSimProducts(
  iso: string,
  options: { signal?: AbortSignal } = {},
): Promise<FiveSimProduct[]> {
  const country = toFiveSimCountry(iso);
  const data = await fiveSimFetch(`/guest/products/${encodeURIComponent(country)}/any`, options);
  if (!data || typeof data !== "object") return [];

  const rates = await supplierNgnRates(["RUB"]);
  const products: FiveSimProduct[] = [];

  for (const [name, val] of Object.entries(data as Record<string, unknown>)) {
    if (!val || typeof val !== "object") continue;
    const entry = val as Record<string, unknown>;
    const priceRub = typeof entry.Price === "number" ? entry.Price : typeof entry.price === "number" ? entry.price : null;
    const quantity = typeof entry.Qty === "number" ? entry.Qty : typeof entry.quantity === "number" ? entry.quantity : 0;
    const category = typeof entry.Category === "string" ? entry.Category : typeof entry.category === "string" ? entry.category : "other";

    if (priceRub === null || priceRub <= 0) continue;

    const costNgn = supplierAmountWithRates(priceRub, "RUB", rates);

    products.push({
      name,
      category,
      quantity,
      priceRub,
      costNgn,
    });
  }

  return products;
}

function parseFiveSimOrder(record: Record<string, unknown>): FiveSimOrder {
  const id = typeof record.id === "number" ? record.id : Number(record.id);
  const phone = typeof record.phone === "string" ? record.phone : "";
  const operator = typeof record.operator === "string" ? record.operator : "";
  const product = typeof record.product === "string" ? record.product : "";
  const priceRub = typeof record.price === "number" ? record.price : 0;
  const statusRaw = typeof record.status === "string" ? record.status.toUpperCase() : "PENDING";
  const status = ["PENDING", "RECEIVED", "FINISHED", "CANCELED", "TIMEOUT", "BANNED"].includes(statusRaw)
    ? (statusRaw as FiveSimOrder["status"])
    : "PENDING";
  const expiresAt = typeof record.expires === "string" ? record.expires : null;
  const createdAt = typeof record.created_at === "string" ? record.created_at : new Date().toISOString();
  const country = typeof record.country === "string" ? record.country : "";

  const rawSms = Array.isArray(record.sms) ? record.sms : [];
  const sms = rawSms.map((item) => {
    const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return {
      id: typeof s.id === "number" ? s.id : 0,
      createdAt: typeof s.created_at === "string" ? s.created_at : "",
      sender: typeof s.sender === "string" ? s.sender : "",
      text: typeof s.text === "string" ? s.text : "",
      code: typeof s.code === "string" ? s.code : null,
    };
  });

  return {
    id,
    phone,
    operator,
    product,
    priceRub,
    status,
    expiresAt,
    sms,
    country,
    createdAt,
  };
}

/** Purchase a single-use number activation from 5SIM */
export async function buyFiveSimActivation(
  iso: string,
  product: string,
  operator = "any",
  options: { onAccepted?: (id: string) => void | Promise<void>; signal?: AbortSignal } = {},
): Promise<FiveSimOrder> {
  const country = toFiveSimCountry(iso);
  const data = await fiveSimFetch(
    `/user/buy/activation/${encodeURIComponent(country)}/${encodeURIComponent(operator)}/${encodeURIComponent(product)}`,
    options,
  );

  if (!data || typeof data !== "object") {
    throw new FiveSimError("Invalid purchase response from 5SIM", 502, "AMBIGUOUS_PURCHASE");
  }

  const order = parseFiveSimOrder(data as Record<string, unknown>);
  if (!order.id || !order.phone) {
    throw new FiveSimError("5SIM purchase missing order ID or phone", 502, "AMBIGUOUS_PURCHASE");
  }

  await options.onAccepted?.(String(order.id));
  return order;
}

/** Purchase a long-term hosting/rental number from 5SIM */
export async function buyFiveSimHosting(
  iso: string,
  product: "3hours" | "1day" | "10days" | "1month" | string,
  operator = "any",
  options: { onAccepted?: (id: string) => void | Promise<void>; signal?: AbortSignal } = {},
): Promise<FiveSimOrder> {
  const country = toFiveSimCountry(iso);
  const data = await fiveSimFetch(
    `/user/buy/hosting/${encodeURIComponent(country)}/${encodeURIComponent(operator)}/${encodeURIComponent(product)}`,
    options,
  );

  if (!data || typeof data !== "object") {
    throw new FiveSimError("Invalid hosting purchase response from 5SIM", 502, "AMBIGUOUS_PURCHASE");
  }

  const order = parseFiveSimOrder(data as Record<string, unknown>);
  if (!order.id || !order.phone) {
    throw new FiveSimError("5SIM hosting purchase missing order ID or phone", 502, "AMBIGUOUS_PURCHASE");
  }

  await options.onAccepted?.(String(order.id));
  return order;
}

/** Check order status and received SMS codes from 5SIM */
export async function checkFiveSimOrder(orderId: string | number): Promise<FiveSimOrder> {
  const data = await fiveSimFetch(`/user/check/${encodeURIComponent(String(orderId))}`);
  if (!data || typeof data !== "object") {
    throw new FiveSimError("Invalid order check response from 5SIM", 502, "INVALID_RESPONSE");
  }
  return parseFiveSimOrder(data as Record<string, unknown>);
}

/** Finish an order on 5SIM */
export async function finishFiveSimOrder(orderId: string | number): Promise<void> {
  await fiveSimFetch(`/user/finish/${encodeURIComponent(String(orderId))}`).catch((err) => {
    logger.warn("5SIM finish order error", { orderId: String(orderId), error: String(err) });
  });
}

/** Cancel an order on 5SIM and trigger refund */
export async function cancelFiveSimOrder(orderId: string | number): Promise<boolean> {
  try {
    const data = await fiveSimFetch(`/user/cancel/${encodeURIComponent(String(orderId))}`);
    const record = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    return record.status === "CANCELED" || record.status === "canceled";
  } catch (err) {
    logger.warn("5SIM cancel order error", { orderId: String(orderId), error: String(err) });
    return false;
  }
}

/** Ban a bad phone number on 5SIM and trigger refund */
export async function banFiveSimOrder(orderId: string | number): Promise<boolean> {
  try {
    const data = await fiveSimFetch(`/user/ban/${encodeURIComponent(String(orderId))}`);
    const record = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    return record.status === "BANNED" || record.status === "banned";
  } catch (err) {
    logger.warn("5SIM ban order error", { orderId: String(orderId), error: String(err) });
    return false;
  }
}

/** Get SMS inbox list for rented/hosting numbers */
export async function getFiveSimHostingInbox(orderId: string | number): Promise<Array<{
  id: number;
  createdAt: string;
  sender: string;
  text: string;
  code: string | null;
}>> {
  const data = await fiveSimFetch(`/user/sms/inbox/${encodeURIComponent(String(orderId))}`);
  if (!data || typeof data !== "object") return [];
  const rawList = Array.isArray((data as { Data?: unknown }).Data) ? (data as { Data: unknown[] }).Data : [];
  return rawList.map((item) => {
    const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return {
      id: typeof s.ID === "number" ? s.ID : typeof s.id === "number" ? s.id : 0,
      createdAt: typeof s.created_at === "string" ? s.created_at : "",
      sender: typeof s.sender === "string" ? s.sender : "",
      text: typeof s.text === "string" ? s.text : "",
      code: typeof s.code === "string" && s.code.trim().length > 0 ? s.code.trim() : null,
    };
  });
}
