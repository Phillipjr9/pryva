import "server-only";

import { randomUUID } from "node:crypto";
import { ProviderError } from "@/lib/providers/types";
import { readJsonWithLimit } from "@/lib/platform/request-body";
import { logger } from "@/lib/platform/logger";
import { createRateLimiter } from "@/lib/platform/rate-limit";
import type { BitcallEsimPlan } from "@/lib/providers/bitcall";
import { extractVerificationCode } from "@/lib/services/email-otp/verification-code";

const DEFAULT_BASE_URL = "https://api.simjuno.com/v1";
const REQUEST_TIMEOUT_MS = 20_000;

// SimJuno rate limits keys to 8 requests per second.
const rateLimiter = createRateLimiter({ windowMs: 1_000, maxRequests: 8 });

export class SimJunoError extends ProviderError {
  constructor(message: string, status = 502, code = "SIMJUNO_ERROR") {
    super(message, { provider: "simjuno", status, code });
    this.name = "SimJunoError";
  }
}

export function simJunoApiKey(): string | null {
  const key = process.env.SIMJUNO_API_KEY?.trim() || process.env.SIM_JUNO_API_KEY?.trim();
  return key ? key : null;
}

export function isSimJunoConfigured(): boolean {
  return simJunoApiKey() !== null;
}

function baseUrl(): string {
  const custom = process.env.SIMJUNO_BASE_URL?.trim();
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

async function simJunoFetch(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    body?: Record<string, unknown>;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<unknown> {
  const key = simJunoApiKey();
  if (!key) throw new SimJunoError("SIMJUNO_API_KEY is not configured", 503, "NO_API_KEY");

  const method = options.method ?? "GET";
  const base = baseUrl();
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;

  // Apply rate limiter budget
  try {
    await rateLimiter("simjuno-api");
  } catch {
    // Continue under budget pressure
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "x-api-key": key,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS)])
        : AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    throw new SimJunoError(
      isTimeout ? "SimJuno took too long to respond" : "Could not reach SimJuno",
      502,
      "UPSTREAM_UNREACHABLE",
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new SimJunoError("SimJuno access denied: check API key", 502, "INVALID_API_KEY");
    }
    if (response.status === 429) {
      throw new SimJunoError("SimJuno rate limit reached", 429, "RATE_LIMITED");
    }
    const text = await response.text().catch(() => "");
    if (
      response.status === 402 ||
      response.status === 400 && (text.includes("balance") || text.includes("insufficient") || text.includes("not enough"))
    ) {
      throw new SimJunoError("SimJuno account balance is insufficient", 402, "INSUFFICIENT_BALANCE");
    }
    if (response.status === 404) {
      throw new SimJunoError("SimJuno package or destination not found", 404, "NOT_FOUND");
    }
    throw new SimJunoError(`SimJuno request failed with status ${response.status}`, response.status >= 500 ? 502 : response.status, "UPSTREAM_ERROR");
  }

  try {
    return await readJsonWithLimit(response, 2_097_152);
  } catch {
    throw new SimJunoError("Invalid JSON from SimJuno", 502, "INVALID_RESPONSE");
  }
}

/* ------------------------------------------------------------------ */
/* 1. Account & Balance                                               */
/* ------------------------------------------------------------------ */

export type SimJunoBalance = {
  /** Balance in USD (e.g. $10.00) */
  balanceUsd: number;
  rawBalance: number;
};

export async function getSimJunoBalance(): Promise<SimJunoBalance> {
  const data = await simJunoFetch("/reseller/balance");
  const record = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const raw = typeof record.balance === "number" ? record.balance : 0;
  return {
    rawBalance: raw,
    balanceUsd: raw / 10_000,
  };
}

/* ------------------------------------------------------------------ */
/* 2. eSIM Catalogue & Management                                     */
/* ------------------------------------------------------------------ */

export type SimJunoDestination = {
  name: string;
  slug: string;
  iso?: string;
  type: "country" | "region" | "global";
};

export type SimJunoPackage = {
  id: string;
  slug: string;
  name: string;
  dataMb: number;
  days: number;
  priceUsd: number;
  smsStatus: number;
  voiceStatus: number;
  unlimited: boolean;
};

export type SimJunoEsimOrder = {
  orderId: string;
  esimId: string;
  qrCodeUrl: string | null;
  ac: string | null;
  shortUrl: string | null;
  status: string;
  totalDataMb: number;
};

/** List all supported destinations */
export async function listSimJunoDestinations(): Promise<SimJunoDestination[]> {
  const data = await simJunoFetch("/esim/destination");
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;

  const destinations: SimJunoDestination[] = [];

  const parseList = (list: unknown, type: SimJunoDestination["type"]) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const name = typeof row.name === "string" ? row.name : "";
      const slug = typeof row.slug === "string" ? row.slug : "";
      const iso = typeof row.iso === "string" ? row.iso.toUpperCase() : undefined;
      if (name && slug) {
        destinations.push({ name, slug, iso, type });
      }
    }
  };

  parseList(record.Country, "country");
  parseList(record.Region, "region");
  parseList(record.Global, "global");

  return destinations;
}

/** List packages for a specific destination slug */
export async function listSimJunoPackages(destinationSlug: string): Promise<SimJunoPackage[]> {
  const data = await simJunoFetch(`/esim/destination/${encodeURIComponent(destinationSlug)}`);
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;
  const list = Array.isArray(record.packages) ? record.packages : [];

  return list.flatMap((item): SimJunoPackage[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : "";
    const slug = typeof row.slug === "string" ? row.slug : "";
    const name = typeof row.name === "string" ? row.name : "";
    const rawPrice = typeof row.price === "number" ? row.price : 0;
    const dataMb = typeof row.data === "number" ? row.data : 0;
    const days = typeof row.day === "number" ? row.day : 7;
    const smsStatus = typeof row.smsStatus === "number" ? row.smsStatus : 0;
    const voiceStatus = typeof row.voiceStatus === "number" ? row.voiceStatus : 0;
    const unlimited = row.unlimited === true;

    if (!slug || rawPrice <= 0) return [];

    return [{
      id,
      slug,
      name,
      dataMb,
      days,
      priceUsd: rawPrice / 10_000,
      smsStatus,
      voiceStatus,
      unlimited,
    }];
  });
}

/** Formats SimJuno packages into standard BitcallEsimPlan shape for EsimCatalog */
export async function listSimJunoEsimPlans(options: { signal?: AbortSignal } = {}): Promise<BitcallEsimPlan[]> {
  if (!isSimJunoConfigured()) return [];

  try {
    const destinations = await listSimJunoDestinations();
    // Fetch packages for top popular destinations (limit to avoid hitting rate budgets)
    const targets = destinations.slice(0, 30);
    const plans: BitcallEsimPlan[] = [];

    await Promise.all(
      targets.map(async (dest) => {
        try {
          const pkgs = await listSimJunoPackages(dest.slug);
          for (const pkg of pkgs) {
            const dataGb = pkg.dataMb ? pkg.dataMb / 1024 : 1;
            plans.push({
              planId: `pln_sj_${pkg.slug}`,
              name: pkg.name || `${dest.name} ${dataGb >= 1 ? `${dataGb}GB` : `${pkg.dataMb}MB`} ${pkg.days} Days`,
              region: dest.type === "global" ? "Global" : dest.type === "region" ? "Regional" : "Travel",
              countries: dest.iso ? [dest.iso] : [],
              allowance: dataGb,
              allowanceUnit: "GB",
              unlimitedData: pkg.unlimited,
              validity: pkg.days,
              validityUnit: "days",
              price: pkg.priceUsd,
              currency: "USD",
              includesPhoneNumber: false,
              supportsVoice: pkg.voiceStatus > 0,
              supportsSms: pkg.smsStatus > 0,
            });
          }
        } catch {
          // Continue with other destinations
        }
      }),
    );

    return plans;
  } catch (error) {
    logger.warn("SimJuno eSIM plans read failed", { error: String(error) });
    return [];
  }
}

/** Order an eSIM package from SimJuno */
export async function buySimJunoEsim(params: {
  packageSlug: string;
  count?: number;
  transactionId?: string;
}): Promise<SimJunoEsimOrder> {
  const transactionId = params.transactionId || `tx_sj_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const cleanSlug = params.packageSlug.replace(/^pln_sj_/, "");

  const data = await simJunoFetch("/esim/order", {
    method: "POST",
    body: {
      transaction_id: transactionId,
      orderList: [
        {
          packageSlug: cleanSlug,
          count: params.count ?? 1,
        },
      ],
    },
  });

  if (!data || typeof data !== "object") {
    throw new SimJunoError("Invalid eSIM order response from SimJuno", 502, "AMBIGUOUS_PURCHASE");
  }

  const record = data as Record<string, unknown>;
  const orderId = typeof record.order_id === "string" ? record.order_id : transactionId;
  const esims = Array.isArray(record.esims) ? record.esims : [];
  const first = (esims[0] && typeof esims[0] === "object" ? esims[0] : {}) as Record<string, unknown>;

  const esimId = typeof first.id === "string" ? first.id : (Array.isArray(record.esim_ids) ? String(record.esim_ids[0]) : "");
  if (!esimId) {
    throw new SimJunoError("SimJuno eSIM purchase missing eSIM ID", 502, "AMBIGUOUS_PURCHASE");
  }

  return {
    orderId,
    esimId,
    qrCodeUrl: typeof first.qrCodeUrl === "string" ? first.qrCodeUrl : null,
    ac: typeof first.ac === "string" ? first.ac : null,
    shortUrl: typeof first.shortUrl === "string" ? first.shortUrl : null,
    status: typeof first.esimStatus === "string" ? first.esimStatus : "ACTIVE",
    totalDataMb: typeof first.totalData === "number" ? first.totalData : 0,
  };
}

/** Get eSIM details by ID */
export async function getSimJunoEsim(esimId: string): Promise<SimJunoEsimOrder & { dataUsageMb: number; expiresAt: string | null }> {
  const data = await simJunoFetch(`/esim/${encodeURIComponent(esimId)}`);
  if (!data || typeof data !== "object") {
    throw new SimJunoError("Invalid eSIM details response from SimJuno", 502, "INVALID_RESPONSE");
  }
  const record = data as Record<string, unknown>;

  return {
    orderId: esimId,
    esimId: typeof record.id === "string" ? record.id : esimId,
    qrCodeUrl: typeof record.qrCodeUrl === "string" ? record.qrCodeUrl : null,
    ac: typeof record.ac === "string" ? record.ac : null,
    shortUrl: typeof record.shortUrl === "string" ? record.shortUrl : null,
    status: typeof record.esimStatus === "string" ? record.esimStatus : "ACTIVE",
    totalDataMb: typeof record.totalData === "number" ? record.totalData : 0,
    dataUsageMb: typeof record.dataUsage === "number" ? record.dataUsage : 0,
    expiresAt: typeof record.expired_time === "string" ? record.expired_time : null,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Number Rentals                                                  */
/* ------------------------------------------------------------------ */

export type SimJunoNumberOffer = {
  productId: string;
  country: string;
  iso: string;
  prefix: string;
  durations: Array<{
    days: number;
    priceUsd: number;
  }>;
};

export type SimJunoRentalOrder = {
  id: string;
  transactionId: string;
  phoneNumber: string;
  country: string;
  days: number;
  status: "active" | "expired" | "refunded" | string;
  amountUsd: number;
  expiresAt: string;
  esimId: string | null;
  messageCount: number;
  createdAt: string;
};

export type SimJunoMessage = {
  id: string;
  sender: string;
  text: string;
  code: string | null;
  receivedAt: string;
};

/** List all available phone numbers for rental */
export async function listSimJunoNumberOffers(): Promise<SimJunoNumberOffer[]> {
  const data = await simJunoFetch("/sms-number/offers");
  if (!Array.isArray(data)) return [];

  return data.flatMap((item): SimJunoNumberOffer[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const productId = typeof row.product_id === "string" ? row.product_id : "";
    const country = typeof row.country === "string" ? row.country : "";
    const iso = typeof row.iso === "string" ? row.iso.toUpperCase() : "";
    const prefix = typeof row.prefix === "string" ? row.prefix : "";
    const rawDurations = Array.isArray(row.durations) ? row.durations : [];

    const durations = rawDurations.flatMap((d) => {
      if (!d || typeof d !== "object") return [];
      const dr = d as Record<string, unknown>;
      const days = typeof dr.days === "number" ? dr.days : 0;
      const price = typeof dr.price === "number" ? dr.price : 0;
      if (days <= 0 || price <= 0) return [];
      return [{ days, priceUsd: price / 10_000 }];
    });

    if (!productId || durations.length === 0) return [];

    return [{
      productId,
      country,
      iso,
      prefix,
      durations,
    }];
  });
}

/** Rent a phone number from SimJuno */
export async function buySimJunoNumberRental(params: {
  productId: string;
  days: number;
  transactionId?: string;
  esimId?: string | null;
}): Promise<SimJunoRentalOrder> {
  const transactionId = params.transactionId || `tx_sjn_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const data = await simJunoFetch("/sms-number/order", {
    method: "POST",
    body: {
      transaction_id: transactionId,
      product_id: params.productId,
      days: params.days,
      esim_id: params.esimId ?? null,
    },
  });

  if (!data || typeof data !== "object") {
    throw new SimJunoError("Invalid number rental response from SimJuno", 502, "AMBIGUOUS_PURCHASE");
  }

  const record = data as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id : "";
  const phoneNumber = typeof record.phone_number === "string" ? record.phone_number : "";

  if (!id || !phoneNumber) {
    throw new SimJunoError("SimJuno rental purchase missing ID or phone number", 502, "AMBIGUOUS_PURCHASE");
  }

  return {
    id,
    transactionId: typeof record.transaction_id === "string" ? record.transaction_id : transactionId,
    phoneNumber: phoneNumber.startsWith("+") ? phoneNumber : `+${phoneNumber}`,
    country: typeof record.name === "string" ? record.name : "",
    days: typeof record.days === "number" ? record.days : params.days,
    status: typeof record.status === "string" ? record.status : "active",
    amountUsd: typeof record.amount === "number" ? record.amount / 10_000 : 0,
    expiresAt: typeof record.expires_at === "string" ? record.expires_at : "",
    esimId: typeof record.esim_id === "string" ? record.esim_id : null,
    messageCount: typeof record.message_count === "number" ? record.message_count : 0,
    createdAt: typeof record.created_at === "string" ? record.created_at : new Date().toISOString(),
  };
}

/** Get SMS messages received by a rented number */
export async function getSimJunoRentalMessages(rentalId: string): Promise<SimJunoMessage[]> {
  const data = await simJunoFetch(`/sms-number/${encodeURIComponent(rentalId)}/messages`);
  if (!Array.isArray(data)) return [];

  return data.flatMap((item): SimJunoMessage[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : "";
    const sender = typeof row.sender === "string" ? row.sender : "";
    const text = typeof row.text === "string" ? row.text : "";
    const receivedAt = typeof row.received_at === "string" ? row.received_at : "";
    const rawCode = typeof row.code === "string" ? row.code.trim() : null;
    const code = rawCode && rawCode.length > 0 ? rawCode : extractVerificationCode(null, text);

    return [{
      id,
      sender,
      text,
      code,
      receivedAt,
    }];
  });
}

/** Get details and status of a rented number */
export async function getSimJunoRental(rentalId: string): Promise<SimJunoRentalOrder> {
  const data = await simJunoFetch(`/sms-number/${encodeURIComponent(rentalId)}`);
  if (!data || typeof data !== "object") {
    throw new SimJunoError("Invalid number rental details response from SimJuno", 502, "INVALID_RESPONSE");
  }
  const record = data as Record<string, unknown>;
  const phoneNumber = typeof record.phone_number === "string" ? record.phone_number : "";

  return {
    id: typeof record.id === "string" ? record.id : rentalId,
    transactionId: typeof record.transaction_id === "string" ? record.transaction_id : "",
    phoneNumber: phoneNumber.startsWith("+") ? phoneNumber : `+${phoneNumber}`,
    country: typeof record.name === "string" ? record.name : "",
    days: typeof record.days === "number" ? record.days : 0,
    status: typeof record.status === "string" ? record.status : "active",
    amountUsd: typeof record.amount === "number" ? record.amount / 10_000 : 0,
    expiresAt: typeof record.expires_at === "string" ? record.expires_at : "",
    esimId: typeof record.esim_id === "string" ? record.esim_id : null,
    messageCount: typeof record.message_count === "number" ? record.message_count : 0,
    createdAt: typeof record.created_at === "string" ? record.created_at : "",
  };
}

/** Link or unlink an eSIM for SMS forwarding */
export async function linkSimJunoNumberToEsim(rentalId: string, esimId: string | null): Promise<void> {
  await simJunoFetch(`/sms-number/${encodeURIComponent(rentalId)}/esim`, {
    method: "PUT",
    body: { esim_id: esimId },
  });
}
