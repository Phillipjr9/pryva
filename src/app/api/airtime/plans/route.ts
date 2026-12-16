import { hiddenResponse, storefrontHidden } from "@/lib/services/storefront";
import { MAX_SNAPSHOT_AGE_MS, readDataSnapshot, type SnapshotValue } from "@/lib/services/data/shared-catalogue";
import { NextResponse } from "next/server";
import { requireAuthApi } from "@/lib/identity/auth";
import {
  ClubkonnectAccountError,
  isClubkonnectCatalogueConfigured,
} from "@/lib/providers/clubkonnect";
import { catalogRateLimiter } from "@/lib/platform/rate-limit";
import { retryAfterReset } from "@/lib/platform/retry-after";
import { logger } from "@/lib/platform/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

/**
 * Snapshots written before this route reported completeness hold a bare array.
 * Reading one after a deploy must not turn every listing into a 503.
 */
function decodeSnapshot(value: unknown): SnapshotValue | null {
  if (Array.isArray(value)) return { plans: value as SnapshotValue["plans"], skipped: 0, emptyNetworks: [] };
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (!Array.isArray(body.plans)) return null;
  const skipped = typeof body.skipped === "number" && Number.isSafeInteger(body.skipped) && body.skipped > 0 ? body.skipped : 0;
  const emptyNetworks = Array.isArray(body.emptyNetworks)
    ? body.emptyNetworks.filter((name): name is string => typeof name === "string" && Boolean(name.trim()))
    : [];
  return { plans: body.plans as SnapshotValue["plans"], skipped, emptyNetworks };
}

export async function GET(request?: Request) {
  if ((await storefrontHidden()).includes("data")) return hiddenResponse();
  const user = await requireAuthApi();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  if (!isClubkonnectCatalogueConfigured()) {
    return NextResponse.json({ error: "The mobile data catalogue is not connected yet.", code: "unconfigured" }, {
      status: 503, headers: { ...headers, "Retry-After": "60" },
    });
  }
  const limit = await catalogRateLimiter(`clubkonnect:plans:${user.id}`);
  if (!limit.allowed || limit.unavailable) return NextResponse.json({ error: "Please try again shortly." }, {
    status: limit.unavailable ? 503 : 429,
    headers: { ...headers, "Retry-After": limit.unavailable ? "30" : retryAfterReset(limit.resetTime) },
  });
  try {
    const snapshot = await readDataSnapshot();
    const catalogue = decodeSnapshot(snapshot.value);
    if (!catalogue || !catalogue.plans.length) {
      logger.warn("Mobile data catalogue unavailable", { reason: "snapshot_empty" });
      return NextResponse.json({ error: "The mobile data catalogue could not be loaded. Please retry." }, { status: 503, headers: { ...headers, "Retry-After": "30" } });
    }
    const age = Date.now() - Date.parse(snapshot.refreshedAt);
    if (!Number.isFinite(age) || age < -60_000 || age > MAX_SNAPSHOT_AGE_MS) {
      logger.warn("Mobile data catalogue unavailable", { reason: "snapshot_expired" });
      return NextResponse.json({ error: "The catalogue snapshot has expired. Please retry shortly." }, { status: 503, headers: { ...headers, "Retry-After": "30" } });
    }
    const params = new URLSearchParams(request ? new URL(request.url).search : "");
    const offset = Number(params.get("offset"));
    const network = params.get("network");
    const type = params.get("type");
    const sort = params.get("sort");
    const query = (params.get("q") ?? "").trim().toLowerCase();
    if (!Number.isSafeInteger(offset) || offset < 0 || query.length > 128) {
      return NextResponse.json({ error: "Invalid page or search." }, { status: 400, headers });
    }
    const all = catalogue.plans;
    const matches = all.filter(plan => (!network || network === plan.networkCode) && (!type || type === plan.dataType) &&
      `${plan.network} ${plan.name} ${plan.dataType ?? ""}`.toLowerCase().includes(query))
      .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "en", { numeric: true })
        : (sort === "high" ? -1 : 1) * (a.publishedAmountKobo - b.publishedAmountKobo));
    return NextResponse.json({
      plans: matches.slice(offset, offset + 20),
      ...(all.length > 20 || params.size ? { page: {
        offset, total: matches.length,
        networks: [...new Map(all.map(plan => [plan.networkCode, plan.network])).entries()],
        types: [...new Set(all.flatMap(plan => plan.dataType ? [plan.dataType] : []))].sort(),
      } } : {}),
      checkedAt: snapshot.refreshedAt,
      stale: snapshot.stale,
      priceKind: "supplier-published",
      // Told to the page, so it can say "some bundles are missing" rather than
      // presenting a partial read as the whole catalogue.
      incomplete: catalogue.skipped > 0 || catalogue.emptyNetworks.length > 0,
      skipped: catalogue.skipped,
      emptyNetworks: catalogue.emptyNetworks,
      checkoutAvailable: false,
      checkoutReason: "Purchase and delivery tracking are being connected. No wallet charge is available from this catalogue yet.",
    }, { headers });
  } catch (error) {
    // No supplier error text or request URL: either may contain credentials.
    if (error instanceof ClubkonnectAccountError) {
      /*
       * The account was answered and refused. Retrying costs the same refusal, so
       * the page must not invite it: this is reported as `unconfigured` — an
       * existing, non-retryable state in the customer's catalogue vocabulary —
       * with wording that describes what the customer can see. The supplier's own
       * status word goes to the log and to the diagnostics feed, never to a
       * customer, because it names the sourcing relationship.
       */
      logger.warn("Mobile data catalogue unavailable", { reason: "account_rejected", code: error.code });
      return NextResponse.json({ error: "Mobile data listings are not available right now.", code: "unconfigured" }, {
        status: 503, headers: { ...headers, "Retry-After": "60" },
      });
    }
    logger.warn("Mobile data catalogue unavailable", { reason: "snapshot_failed" });
    return NextResponse.json({ error: "The mobile data catalogue could not be loaded. Please retry." }, { status: 503, headers: { ...headers, "Retry-After": "30" } });
  }
}
