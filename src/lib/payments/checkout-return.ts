import { WALLET_TOPUP_MIN_NGN, WALLET_TOPUP_MAX_NGN } from "./topup-limits";
// Navigation hint only. Never store recipient data, quote tokens or payment authority.
function allowed(path: string) {
  return /^\/dashboard\/(?:accounts|proxies|digital-(?:codes|esims|topups)\?product=[a-zA-Z0-9_-]{1,160}|telegram-stars|services\/(?:boost|otp|plan)\/[a-zA-Z0-9_-]{1,160}(?:\?country=[a-z]{2}(?:&from=numbers)?)?)$/.test(path);
}

const key = (user: string, reference = "") => `pryva:resume:${encodeURIComponent(user)}:${reference}`;

export type Selection = {
  quantity?: number; product?: string; country?: string; region?: string; format?: number;
  category?: number | null; subcategory?: number | null; page?: number; sort?: string; inStock?: boolean; title?: string;
};

export function startCheckoutReturn(user: string, path: string, shortfall?: number, selection?: Selection) {
  try {
    sessionStorage.removeItem(key(user));
    if (allowed(path)) sessionStorage.setItem(key(user), JSON.stringify({ path, shortfall, selection, expires: Date.now() + 30 * 60_000 }));
  } catch { /* Wallet funding must work even without a return hint. */ }
}

export function readCheckoutReturn(user: string, reference: string): string | null {
  try {
    const entry = JSON.parse(sessionStorage.getItem(key(user, reference)) ?? "null");
    if (typeof entry?.path === "string" && allowed(entry.path) && Number.isSafeInteger(entry.expires) && entry.expires > Date.now()) return entry.path;
    sessionStorage.removeItem(key(user, reference));
  } catch { /* Treat unavailable or corrupt storage as no selection. */ }
  return null;
}

export function bindCheckoutReturn(user: string, reference: string) {
  try {
    const path = readCheckoutReturn(user, "");
    const entry = JSON.parse(sessionStorage.getItem(key(user)) ?? "null");
    sessionStorage.removeItem(key(user));
    if (path && reference && window.location.hash === "#fund-order") {
      sessionStorage.setItem(key(user, reference), JSON.stringify({ ...entry, path, expires: Date.now() + 60 * 60_000 }));
    }
  } catch { /* Independent of payment recovery. */ }
}

export function suggestedFunding(user: string) {
  try {
    if (window.location.hash !== "#fund-order" || !readCheckoutReturn(user, "")) return "";
    const { shortfall } = JSON.parse(sessionStorage.getItem(key(user))!);
    if (Number.isSafeInteger(shortfall) && shortfall > 0 && shortfall <= WALLET_TOPUP_MAX_NGN) return String(Math.max(WALLET_TOPUP_MIN_NGN, shortfall));
  } catch { /* Manual amount entry remains available. */ }
  return "";
}

// Copy only on an explicit return click. No credentials or purchase requests.
export function prepareSelection(user: string, reference: string) {
  try {
    sessionStorage.removeItem(key(user, "selection"));
    if (!readCheckoutReturn(user, reference)) return;
    const entry = JSON.parse(sessionStorage.getItem(key(user, reference))!);
    if (entry.selection) sessionStorage.setItem(key(user, "selection"), JSON.stringify(entry));
  } catch { /* The shop still opens normally. */ }
}

export function takeSelection(user: string): Selection | null {
  try {
    const path = readCheckoutReturn(user, "selection");
    if (!path || path !== window.location.pathname + window.location.search) return null;
    const entry = JSON.parse(sessionStorage.getItem(key(user, "selection"))!);
    sessionStorage.removeItem(key(user, "selection"));
    return entry.selection ?? null;
  } catch { return null; }
}
