import type { ServiceId } from "@/lib/services/registry";

/**
 * What a service can actually do right now.
 *
 * Kept apart from `service-readiness.ts` (which imports supplier configuration
 * and is therefore server-only) so the hub's client component can label a
 * category without pulling keys into the browser bundle.
 */
export type ServiceState = "demo" | "buy" | "preview" | "free" | "paused" | "unavailable";

/** Customer-facing wording. Short enough for a badge, explicit enough to be true. */
export const SERVICE_STATE_LABEL: Record<ServiceState, string> = {
  demo: "Preview only",
  buy: "Ordering enabled",
  preview: "Catalogue only",
  free: "Free tool",
  paused: "Ordering paused",
  unavailable: "Not connected",
};

/** Where the state comes from, for the hub's summary line and the audit doc. */
export const SERVICE_STATE_NOTE: Record<ServiceState, string> = {
  demo: "this preview does not process orders",
  buy: "ordering is set up; availability is checked for each listing",
  preview: "listings can be browsed; checkout is not open",
  free: "no payment involved",
  paused: "new orders are temporarily on hold",
  unavailable: "no supplier integration exists yet",
};

/**
 * Display order: what a customer can do now, then what is nearly ready, then
 * what is only a catalogue, then what has nothing behind it. Ties keep the
 * catalogue's own order, so the arrangement is stable between renders.
 *
 *   buy 0 → free 1 → paused 2 → preview 3 → unavailable 4
 */
export const SERVICE_STATE_RANK: Record<ServiceState, number> = {
  demo: 5,
  buy: 0,
  free: 1,
  paused: 2,
  preview: 3,
  unavailable: 4,
};

export const SERVICE_STATE_DOT: Record<ServiceState, string> = {
  demo: "bg-slate-400",
  buy: "bg-emerald-500",
  preview: "bg-amber-400",
  free: "bg-indigo-400",
  paused: "bg-slate-400",
  unavailable: "bg-rose-400",
};

export type ServiceReadinessEntry = {
  /** The registry is the vocabulary; this file must not keep a second copy. */
  id: ServiceId;
  label: string;
  state: ServiceState;
  /** One sentence a customer can act on, shown beside the category. */
  detail: string;
};

/** Stable ordering used by the service hub and the dashboard tiles. */
export function orderByReadiness<T extends { state: ServiceState }>(entries: T[]): T[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) =>
      SERVICE_STATE_RANK[a.entry.state] - SERVICE_STATE_RANK[b.entry.state] || a.index - b.index,
    )
    .map(({ entry }) => entry);
}

/** A sentence for the hub: only the states that are actually present. */
export function readinessSummary(entries: Array<{ state: ServiceState }>, hideEnabled = false): string {
  if (entries.length === 0) return "";
  if (entries.every(entry => entry.state === "demo")) return "Read-only preview. Browse services here; purchases and payments are disabled in this demo.";
  const counts = new Map<ServiceState, number>();
  for (const entry of entries) {
    if (!hideEnabled || entry.state !== "buy") counts.set(entry.state, (counts.get(entry.state) ?? 0) + 1);
  }
  const order: ServiceState[] = ["buy", "free", "paused", "preview", "unavailable", "demo"];
  const parts = order
    .map((state) => ({ state, count: counts.get(state) ?? 0 }))
    .filter(({ count }) => count > 0)
    .map(({ state, count }) => `${count} ${SERVICE_STATE_LABEL[state].toLowerCase()}`);
  return parts.length ? `This deployment: ${parts.join(" · ")}.` : "";
}

/** Customer views omit enabled-ordering counts but retain important availability warnings. */
export function customerReadinessSummary(entries: Array<{ state: ServiceState }>): string {
  return readinessSummary(entries, true);
}
