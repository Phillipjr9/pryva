import { otpRoute } from "@/lib/services/numbers/otp-route";
import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { catalogSnapshots } from "@/db/schema";
import { supplierCatalogueKey } from "@/lib/platform/supplier-key";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { getBitcallBalance, isBitcallConfigured } from "@/lib/providers/bitcall";
import { getFiveSimProfile, isFiveSimConfigured } from "@/lib/providers/fivesim";
import { getFleexaBalance, isFleexaConfigured } from "@/lib/providers/fleexa";
import { getSmmBalance, isSmmPanelConfigured, smmPanelApiUrlSetting } from "@/lib/providers/smm-panel";
import { isAccsZoneConfigured } from "@/lib/providers/accszone";
import { isBulkaccConfigured } from "@/lib/providers/bulkacc";

export function fundingMessage({ balance, currency }: { balance: number | null; currency: string | null }) {
  if (balance === null || !Number.isFinite(balance)) return "Balance unavailable";
  const unit = currency?.trim().toUpperCase();
  if (!unit || !/^[A-Z]{3}$/.test(unit)) return "Currency unconfirmed";
  const threshold = Number(process.env[`SUPPLIER_LOW_BALANCE_${unit}`]);
  const low = balance <= 0 || (Number.isFinite(threshold) && threshold > 0 && balance < threshold);
  return `${low ? "Low balance · " : ""}${balance.toLocaleString("en-NG", { maximumFractionDigits: 8 })} ${unit}`;
}

// Each check returns only operator-facing text, never supplier payloads or keys.
export function monitoredFeeds() {
  const key = supplierCatalogueKey;
  const bitcall = `${process.env.BITCALL_KEY_ID?.trim() ?? ""}\0${process.env.BITCALL_API_SECRET?.trim() ?? ""}`;
  const fivesim = process.env.FIVESIM_API_KEY?.trim() ?? "";
  const fleexa = process.env.FLEEXA_API_KEY?.trim() ?? "";
  const primary = isBulkaccConfigured(), secondary = isAccsZoneConfigured();
  return [
    otpRoute() === "fivesim" ? { id: "otp", name: "5SIM.net", scope: "SMS OTP verification", configured: isFiveSimConfigured(), ttl: 30,
      key: key("fivesim-otp:ng", fivesim),
      refresh: async () => (await import("@/lib/providers/fivesim")).listFiveSimProducts("ng"),
      balance: async () => {
        const profile = await getFiveSimProfile().catch(() => null);
        return profile ? fundingMessage({ balance: profile.balance, currency: "RUB" }) : "Balance unavailable";
      } } :
    otpRoute() === "fleexa" ? { id: "otp", name: "Fleexa", scope: "SMS6 verification", configured: isFleexaConfigured(), ttl: 30,
      key: key("fleexa-sms6:ng", fleexa),
      refresh: async () => (await import("@/lib/providers/fleexa")).checkFleexaOtp6Nigeria(),
      balance: async () => fundingMessage(await getFleexaBalance()) } :
    { id: "otp", name: "Bitcall", scope: "OTP country directory", configured: isBitcallConfigured(), ttl: 300,
      key: key("bitcall-otp-countries", bitcall),
      refresh: async () => (await import("@/lib/services/numbers/otp-suppliers")).bitcallCountries(false),
      balance: async () => {
        const wallet = await getBitcallBalance();
        const main = fundingMessage(wallet);
        if (wallet.balance === null || !wallet.currency) return main;
        const held = wallet.reserved == null ? "unknown" : `${wallet.reserved.toLocaleString("en-NG", { maximumFractionDigits: 8 })} ${wallet.currency}`;
        return `${main} available · On hold: ${held}`;
      } },
    { id: "esim", name: "Bitcall", scope: "Travel eSIMs", configured: isBitcallConfigured(), ttl: 30,
      key: key("bitcall-esim", bitcall), refresh: async () => (await import("@/lib/services/esim/esim-catalog")).readEsimCatalog(true) },
    { id: "rentals", name: "Fleexa", scope: "Number rentals", configured: isFleexaConfigured(), ttl: 30,
      key: key("fleexa-rentals", fleexa), balance: async () => {
        const wallet = await getFleexaBalance();
        const main = fundingMessage(wallet);
        if (wallet.currency !== "NGN" || wallet.bonusBalance == null) return main;
        return `${main} (main) · Bonus: ₦${wallet.bonusBalance.toLocaleString("en-NG", { minimumFractionDigits: 2 })} (restricted)`;
      },
      refresh: async () => (await import("@/lib/services/numbers/fleexa-catalog")).readSupplierSnapshot(true) },
    { id: "email", name: "Fleexa", scope: "Email listings", configured: isFleexaConfigured(), ttl: 30,
      key: key("fleexa-email", fleexa) },
    { id: "proxies", name: "Fleexa", scope: "Residential proxies", configured: isFleexaConfigured(), ttl: 30,
      key: key("fleexa-proxies", fleexa), balance: async () => fundingMessage(await getFleexaBalance()),
      refresh: async () => (await import("@/lib/providers/fleexa")).getFleexaProxyCatalogue() },
    { id: "social", name: "SMM panel", scope: "Social promotion", configured: isSmmPanelConfigured(), ttl: 30,
      key: key("boosts", `${smmPanelApiUrlSetting()}\0${process.env.SMM_PANEL_API_KEY?.trim() ?? ""}`),
      balance: async () => fundingMessage(await getSmmBalance()),
      refresh: async () => (await import("@/lib/services/boosts/smm-catalog")).readBoostSnapshot(true) },
    { id: "accszone", name: "AccsZone", scope: "Account funding", configured: secondary, ttl: 0,
      key: "wallet:accszone", balance: async () => fundingMessage({ currency: "USD",
        balance: Number(await (await import("@/lib/providers/accszone")).getBalance()) }) },
    { id: "bulkacc", name: "BulkAcc", scope: "Account funding", configured: primary, ttl: 0,
      key: "wallet:bulkacc", balance: async () => fundingMessage({ currency: "USD",
        balance: (await (await import("@/lib/providers/bulkacc")).getBalanceMicros()) / 1_000_000 }) },
    { id: "accounts", name: "Accounts marketplace", scope: "Complete listings", configured: primary || secondary, ttl: 300,
      key: `accounts:v2:${primary}:${secondary}`, refresh: async () => (await import("@/lib/services/accounts/marketplace-suppliers")).listMarketplaceCategories() },
  ];
}

type Metadata = Pick<typeof catalogSnapshots.$inferSelect, "refreshedAt" | "leaseOwner" | "leaseExpiresAt">;
export function feedStatus(row: Metadata | undefined, ttl: number, now: number) {
  if (row?.leaseExpiresAt && row.leaseExpiresAt.getTime() > now) return row.leaseOwner ? "Refreshing" : "Retry cooldown";
  if (!row?.refreshedAt) return "Not published";
  return now - row.refreshedAt.getTime() < ttl * 1000 ? "Fresh" : "Refresh due";
}

export async function readMonitor() {
  const feeds = monitoredFeeds();
  const snapshots = new Map<string, Metadata>();
  let readable = persistentDatabaseConfigured();
  if (readable) {
    try {
      const { key, refreshedAt, leaseOwner, leaseExpiresAt } = catalogSnapshots;
      const rows = await db.select({ key, refreshedAt, leaseOwner, leaseExpiresAt }).from(catalogSnapshots)
        .where(inArray(key, feeds.filter(feed => feed.configured && feed.ttl > 0).map(feed => feed.key)));
      for (const row of rows) snapshots.set(row.key, row);
    } catch { readable = false; }
  }
  const now = Date.now();
  return feeds.map(({ id, name, scope, configured, ttl, key, balance, refresh }) => {
    const row = snapshots.get(key);
    return { id, name, scope, configured, balance: !!balance, refresh: !!refresh,
      published: row?.refreshedAt?.toISOString() ?? null,
      status: !configured ? "Not configured" : ttl === 0 ? "Balance only" : !readable ? "Store unavailable" : feedStatus(row, ttl, now) };
  });
}
