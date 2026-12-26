import { useMemo } from "react";
import { orderByReadiness, SERVICE_STATE_LABEL, type ServiceReadinessEntry } from "@/lib/services/service-states";
import { EXPLORER_CATEGORIES, explorerCategory, type ExplorerCategory, type ExplorerFilter } from "@/lib/services/service-explorer";

const SERVICE_CATEGORY_GROUPS: ReadonlyArray<{
  id: string;
  label: string;
  categories: readonly ExplorerCategory[];
}> = [
  {
    id: "connectivity",
    label: "Phone & connectivity",
    categories: ["numbers", "verification", "esim", "data", "proxies"],
  },
  {
    id: "digital-products",
    label: "Digital products & accounts",
    categories: ["accounts", "subscriptions", "games", "topups", "gift-cards", "prepaid"],
  },
  {
    id: "growth-tools",
    label: "Growth & everyday tools",
    categories: ["social", "email", "tools"],
  },
];

export function CategorySelect({ hidden = [], category, readiness, chooseCategory }: {
  hidden?: string[]; category: ExplorerFilter; readiness: ServiceReadinessEntry[]; chooseCategory: (id: ExplorerFilter) => void;
}) {
  const selectedCategory = EXPLORER_CATEGORIES.find(entry => entry.id === category);
  const readinessById = useMemo(() => new Map(readiness.map(entry => [entry.id, entry])), [readiness]);
  // Categories a customer can act on come first; ties keep the catalogue order.
  // The constant itself is untouched, so links and tests stay stable.
  const orderedCategories = useMemo(() => {
    // Ordering is derived here as well as on the server: the prop arrives
    // sorted, but a component that reorders silently when handed a different
    // array is one refactor away from putting an unconnected category first.
    const entries = EXPLORER_CATEGORIES.map((entry) => ({
      entry,
      state: readinessById.get(entry.id)?.state ?? ("unavailable" as const),
      known: readinessById.has(entry.id),
    }));
    const known = orderByReadiness(entries.filter((item) => item.known)).map((item) => item.entry);
    const unknown = entries.filter((item) => !item.known).map((item) => item.entry);
    return [...known, ...unknown].filter(entry => !hidden.includes(entry.id));
  }, [readinessById, hidden]);
  return (
    <div className="mt-3 sm:mt-4">
      <label htmlFor="service-category" className="sr-only">Service category</label>
      <select
        id="service-category"
        value={category}
        onChange={(event) => chooseCategory(explorerCategory(event.target.value))}
        aria-describedby={selectedCategory ? "service-category-description" : undefined}
        className="min-h-11 w-full rounded-2xl border border-lav-200/90 bg-white px-4 py-2.5 text-meta font-bold text-ink shadow-xs transition-all focus:border-lav-400 focus:outline-none focus:ring-4 focus:ring-lav-200/50 sm:max-w-lg"
      >
        <option value="all">All categories</option>
        {SERVICE_CATEGORY_GROUPS.map((group) => (
          <optgroup key={group.id} label={group.label}>
            {orderedCategories.filter((entry) => group.categories.includes(entry.id)).map((entry) => {
              const state = readinessById.get(entry.id);
              return (
                <option key={entry.id} value={entry.id}>
                  {entry.id === "topups" && hidden.includes("stars") ? "Digital top-ups" : entry.label}{state && state.state !== "buy" ? ` · ${SERVICE_STATE_LABEL[state.state]}` : ""}
                </option>
              );
            })}
          </optgroup>
        ))}
      </select>
      {selectedCategory && (
        <p id="service-category-description" className="mt-2 text-meta text-ink-3">{selectedCategory.description}</p>
      )}
    </div>
  );
}
