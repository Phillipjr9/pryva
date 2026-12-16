import "server-only";
import { createHash } from "node:crypto";
import { listClubkonnectCatalogue, type ClubkonnectCatalogue } from "@/lib/providers/clubkonnect";
import { readSharedSnapshot } from "@/lib/platform/shared-snapshot";

/**
 * How old a published catalogue may be before it is withheld.
 *
 * This used to be thirty minutes. The snapshot refreshes itself every minute, so
 * the only way to exceed thirty minutes is for the supplier read to keep failing —
 * and withholding the last complete catalogue then replaced browsable listings
 * with "the snapshot has expired, retry shortly", which no amount of retrying
 * could fix. Published prices on this page are explicitly not checkout quotes
 * (`checkoutAvailable` is false), so a six-hour-old complete catalogue is far more
 * useful than an empty page, and the response still says `stale: true`.
 */
export const MAX_SNAPSHOT_AGE_MS = 6 * 60 * 60_000;

export type SnapshotValue = Pick<ClubkonnectCatalogue, "plans" | "skipped" | "emptyNetworks">;

export function dataSnapshotKey() {
  const account = createHash("sha256").update(process.env.CLUBKONNECT_USER_ID?.trim() ?? "").digest("hex").slice(0, 24);
  return `clubkonnect:data:v1:${account}`;
}

export function readDataSnapshot() {
  return readSharedSnapshot<SnapshotValue>({
    key: dataSnapshotKey(),
    ttlMs: 60_000,
    maxAgeMs: MAX_SNAPSHOT_AGE_MS,
    coolColdFailure: true,
    refresh: async () => {
      const catalogue = await listClubkonnectCatalogue();
      return {
        value: { plans: catalogue.plans, skipped: catalogue.skipped, emptyNetworks: catalogue.emptyNetworks },
        checkedAt: new Date().toISOString(),
      };
    },
  });
}
