import { otpRoute } from "@/lib/services/numbers/otp-route";
import { coreServices, launchOptions, retiredFamilies } from "./visibility";
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { salesControls } from "@/db/schema";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import type { ServiceReadinessEntry } from "./service-states";

export const lanes = {
  otp: "Single-use numbers & app verification", rentals: "Number rentals", accounts: "Marketplace accounts",
  social: "Social promotion", esim: "Travel eSIMs", proxies: "Proxy plans", codes: "Digital codes & brand vouchers",
  topups: "Direct & login top-ups", stars: "Telegram Stars", wallet: "New wallet gift cards",
};
export const sources = {
  "source:bitcall": otpRoute() === "fleexa" ? "Bitcall · eSIMs" : "Bitcall · verification & eSIMs", "source:fleexa": otpRoute() === "fleexa" ? "Fleexa · verification, rentals & proxies" : "Fleexa · rentals & proxies",
  "source:foxreload": "FoxReload · digital products, Stars & eSIMs", "source:smm": "SMM panel · promotions",
  "source:p1": "BulkAcc · backup · p1", "source:p2": "AccsZone · primary · p2",
};
export type Lane = keyof typeof lanes;
export type Source = keyof typeof sources;
export const switches = { "emergency:orders": "All new service orders", "emergency:signup": "New registrations", ...lanes, ...sources, ...Object.fromEntries(Object.entries(coreServices).map(([id, label]) => [`hide:${id}`, label])),  ...Object.fromEntries(Object.entries(launchOptions).map(([id, label]) => [`show:${id}`, label])) };
export const pausedMessage = "New purchases are temporarily paused for maintenance. Existing orders remain available in My orders.";
export function pausedResponse() {
  return Response.json({ ok: false, error: pausedMessage, code: "sales_paused" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
}
export function numberLane(slug: string): Lane {
  return slug.startsWith("rent-") ? "rentals" : "otp";
}
export function validSwitches(input: unknown): input is string[] {
  return Array.isArray(input) && input.length <= Object.keys(switches).length &&
    input.every(key => typeof key === "string" && Object.hasOwn(switches, key)) && new Set(input).size === input.length;
}
export async function readControls() {
  if (!persistentDatabaseConfigured()) return null;
  try {
    const [state] = await db.select().from(salesControls).where(eq(salesControls.id, 1));
    return state && validSwitches(state.paused) ? state : null;
  } catch { return null; }
}

export async function registrationPaused() {
  if (!persistentDatabaseConfigured()) return false;
  const state = await readControls();
  return !state || state.paused.includes("emergency:signup");
}

const defaults: Partial<Record<Lane, Source>> = {
  otp: otpRoute() === "fleexa" ? "source:fleexa" : "source:bitcall", rentals: "source:fleexa", proxies: "source:fleexa", social: "source:smm",
  stars: "source:foxreload", topups: "source:foxreload", codes: "source:foxreload",
};
export function blocked(paused: readonly string[], lane: Lane, source = defaults[lane]) {
  if (paused.includes("emergency:orders")) return true;
  if (source === "source:foxreload" || ["stars", "codes", "topups"].includes(lane)) return true;
  const family = lane === "otp" ? "verification" : lane === "rentals" ? "numbers" : lane;
  if (paused.includes(`hide:${family}`) || paused.includes(lane)) return true;
  if (source) return paused.includes(source);
  if (lane === "accounts") return paused.includes("source:p1") && paused.includes("source:p2");
  if (lane === "esim") return paused.includes("source:bitcall");
  return false;
}
// Always read at purchase time, never trust the cached directory or a browser flag.
export async function salesPaused(lane: Lane | Lane[], source?: Source) {
  if (!persistentDatabaseConfigured()) return false; // preview has its own financial gate
  const state = await readControls();
  return !state || (Array.isArray(lane) ? lane : [lane]).some(key => blocked(state.paused, key, source));
}
export async function applySalesControls(entries: ServiceReadinessEntry[]) {
  if (!persistentDatabaseConfigured() || entries.every(entry => entry.state === "demo")) return entries;
  const state = await readControls();
  const paused = state?.paused ?? Object.keys(switches);
  const categories: Partial<Record<ServiceReadinessEntry["id"], Lane[]>> = {
    verification: ["otp"], numbers: ["rentals", "otp"], accounts: ["accounts"], social: ["social"],
    esim: ["esim"], proxies: ["proxies"], "gift-cards": ["codes"], topups: ["topups", "stars"],
    games: ["codes", "topups"], subscriptions: ["codes", "topups"],
  };
  const { supplierConfigured } = await import("./service-config");
  return entries.map(entry => {
    if (paused.includes("emergency:orders") && entry.state === "buy") return { ...entry, state: "paused" as const, detail: pausedMessage };
    if (entry.id === "numbers" && entry.state === "buy") {
      const otp = supplierConfigured(otpRoute()) && !blocked(paused, "otp");
      const rental = supplierConfigured("fleexa") && !blocked(paused, "rentals");
      if (!otp && !rental) return { ...entry, state: "paused" as const, detail: pausedMessage };
      if (!otp) return { ...entry, detail: "Only eligible rental plans can be ordered right now." };
    }
    const routes = categories[entry.id];
    if (!routes || !routes.every(lane => blocked(paused, lane))) return entry;
    return { ...entry, state: "paused" as const, detail: pausedMessage };
  });
}

export function controlList() {
  return Object.entries(switches).filter(([key]) => !["source:foxreload", "codes", "wallet"].includes(key) && !retiredFamilies.has(key.replace(/^(hide|show):/, ""))).map(([key, label]) => {
    const single = defaults[key as Lane];
    const routes = key === "accounts" ? ["source:p1", "source:p2"] : key === "esim" ? ["source:bitcall"] : single ? [single] : [];
    return { key, label, routes };
  });
}
