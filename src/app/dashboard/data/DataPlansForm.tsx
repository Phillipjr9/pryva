"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { catalogueFailureReason, fetchCatalogue, SHARED_CATALOGUE_TIMEOUT_MS, type CatalogueFailureReason } from "@/lib/platform/catalog-fetch";
import { retryAfterDeadline } from "@/lib/platform/retry-after";
import { useRetryCooldown } from "@/lib/platform/use-retry-cooldown";
import { QuickShortcuts } from "@/components/QuickShortcuts";
import type { PublicUser } from "@/lib/identity/auth";
import type { ClubkonnectPlan } from "@/lib/providers/clubkonnect";

interface DataPlansFormProps { user?: PublicUser; initialPlanId?: string }
type DisplayPlan = Pick<ClubkonnectPlan, "id" | "network" | "networkCode" | "name" | "publishedAmountKobo" | "dataType">;
type Catalogue = {
  page?: { offset: number; total: number; networks: [string, string][]; types: string[] };
  url?: string;
  plans: DisplayPlan[];
  checkedAt: string | null;
  stale: boolean;
  checkoutReason: string;
  /** Something was missing from this read — malformed rows here, or on the server. */
  incomplete: boolean;
  /** Networks that were published with no readable bundle at all. */
  emptyNetworks: string[];
};
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });

/** "a", "a and b", "a, b and c" — a list a customer can read out loud. */
function listNames(names: string[]): string {
  const unique = [...new Set(names)];
  return unique.length <= 1 ? unique.join("") : `${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`;
}

/** A malformed row must not take down the page or hide other usable bundles. */
function readCatalogue(value: unknown): Catalogue | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (!Array.isArray(body.plans)) return null;
  const plans: DisplayPlan[] = [];
  const seen = new Set<string>();
  const emptyNetworks: string[] = [];
  let incomplete = false;
  for (const raw of body.plans) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { incomplete = true; continue; }
    const plan = raw as Record<string, unknown>;
    if (typeof plan.id !== "string" || !plan.id.trim() || seen.has(plan.id) ||
        typeof plan.network !== "string" || !plan.network.trim() || typeof plan.networkCode !== "string" || !plan.networkCode.trim() ||
        typeof plan.name !== "string" || !plan.name.trim() || typeof plan.publishedAmountKobo !== "number" ||
        !Number.isSafeInteger(plan.publishedAmountKobo) || plan.publishedAmountKobo <= 0 ||
        !(plan.dataType === undefined || plan.dataType === null || typeof plan.dataType === "string")) {
      incomplete = true; continue;
    }
    seen.add(plan.id);
    plans.push({ id: plan.id, network: plan.network, networkCode: plan.networkCode, name: plan.name,
      publishedAmountKobo: plan.publishedAmountKobo, dataType: typeof plan.dataType === "string" ? plan.dataType : null });
  }
  // The server counts what it could not read; a partial catalogue is reported
  // rather than presented as the whole thing.
  if (body.incomplete === true) incomplete = true;
  if (Array.isArray(body.emptyNetworks)) {
    for (const name of body.emptyNetworks) if (typeof name === "string" && name.trim()) emptyNetworks.push(name.trim());
  }
  const checkedAt = typeof body.checkedAt === "string" && Number.isFinite(Date.parse(body.checkedAt)) ? body.checkedAt : null;
  const checkoutReason = typeof body.checkoutReason === "string" && body.checkoutReason.trim()
    ? body.checkoutReason : "Purchasing is unavailable from this catalogue.";
  if (!checkedAt || typeof body.stale !== "boolean" || checkoutReason !== body.checkoutReason) incomplete = true;
  return { plans, checkedAt, stale: body.stale !== false, checkoutReason, incomplete, emptyNetworks };
}

export function DataPlansForm({ initialPlanId }: DataPlansFormProps) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [error, setError] = useState("");
  const [errorReason, setErrorReason] = useState<CatalogueFailureReason | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const retryBlocked = useRetryCooldown(retryAt);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [offset, setOffset] = useState(0);
  const [bundleType, setBundleType] = useState("");
  const [sort, setSort] = useState("low");
  const [network, setNetwork] = useState("");
  const [search, setSearch] = useState("");
  const page = catalogue?.page;
  const params = new URLSearchParams();
  if (page) {
    if (offset) params.set("offset", String(offset));
    if (search.trim()) params.set("q", search.trim());
    if (network) params.set("network", network);
    if (bundleType) params.set("type", bundleType);
    if (sort !== "low") params.set("sort", sort);
  }
  const url = "/api/airtime/plans" + (params.size ? `?${params}` : "");
  const pending = Boolean(catalogue && catalogue.url !== url);
  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      setLoading(true);
      setError("");
      fetchCatalogue(url, controller.signal, { timeoutMs: SHARED_CATALOGUE_TIMEOUT_MS })
        .then(async response => {
          const body = await response.json().catch(() => null);
          if (!response.ok) {
            if (!controller.signal.aborted) {
              setErrorReason(catalogueFailureReason(response.status, body?.code));
              setRetryAt(retryAfterDeadline(response.headers?.get("retry-after") ?? null, response.status === 429 ? 60_000 : 0));
            }
            throw new Error(typeof body?.error === "string" ? body.error : "Unable to load data plans.");
          }
          const next = readCatalogue(body);
          if (!next || (body.plans.length > 0 && next.plans.length === 0)) throw new Error("The data catalogue could not be read.");
          if (!controller.signal.aborted) { setCatalogue({ ...next, url, page: body.page }); setErrorReason(null); }
        })
        .catch((reason: unknown) => {
          if (!controller.signal.aborted) setError(reason instanceof Error && reason.name !== "TimeoutError" ? reason.message : "Unable to load data plans. Please check your connection.");
        })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    };
    const timer = setTimeout(load, url.includes("q=") ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [reload, url]);
  const plans = catalogue?.plans ?? [];
  const networks = page?.networks ?? [...new Map(plans.map(plan => [plan.networkCode, plan.network])).entries()];
  const types = page?.types ?? [...new Set(plans.flatMap(plan => plan.dataType ? [plan.dataType] : []))].sort();
  const activeType = types.length > 1 && types.includes(bundleType) ? bundleType : "";
  const visible = plans.filter(plan => (!activeType || plan.dataType === activeType) && (!network || plan.networkCode === network) &&
    `${plan.network} ${plan.name} ${plan.dataType ?? ""}`.toLowerCase().includes(search.toLowerCase().trim()))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "en", { numeric: true })
      : (sort === "low" ? 1 : -1) * (a.publishedAmountKobo - b.publishedAmountKobo));
  return <section className="space-y-4" aria-label="Live mobile data catalogue">
    <div className="grid items-end gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2 xl:grid-cols-5">
      <label className="text-meta font-semibold text-ink">Network
        <select className="field mt-1 block font-normal" value={network} onChange={event => { setOffset(0); setNetwork(event.target.value); }}>
          <option value="">All networks</option>
          {networks.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      {types.length > 1 && <label className="text-meta font-semibold text-ink">Bundle type
        <select className="field mt-1 block font-normal" value={activeType} onChange={event => { setOffset(0); setBundleType(event.target.value); }}>
          <option value="">All bundle types</option>
          {types.map(type => <option key={type}>{type}</option>)}
        </select>
      </label>}
      <label className="text-meta font-semibold text-ink">Search bundles
        <input className="field mt-1 block font-normal" maxLength={128} value={search} onChange={event => { setOffset(0); setSearch(event.target.value); }} placeholder="e.g. 1GB or monthly" />
      </label>
      <label className="text-meta font-semibold text-ink">Sort by
        <select className="field mt-1 block font-normal" value={sort} onChange={event => { setOffset(0); setSort(event.target.value); }}>
          <option value="low">Lowest price</option>
          <option value="high">Highest price</option>
          <option value="name">Name (A–Z)</option>
        </select>
      </label>
      <button className="btn btn-ghost min-h-12 disabled:opacity-50" disabled={loading || retryBlocked || errorReason === "unconfigured" || errorReason === "sign-in"} onClick={() => { setLoading(true); setError(""); setErrorReason(null); setRetryAt(0); setReload(value => value + 1); }}>Reload listings</button>
    </div>
    {catalogue && <QuickShortcuts
      label="Quick network shortcuts"
      title="Find a network:"
      description="Network names come from the loaded catalogue; stock is not reported and listings may change."
      options={networks.map(([code, name]) => ({ key: code, label: name }))}
      selected={network || null}
      onSelect={(code) => { setOffset(0); setNetwork((current) => current === code ? "" : code); setSearch(""); }}
      onClear={() => { setOffset(0); setNetwork(""); }}
      clearLabel="All networks"
      alwaysShowClear
    />}
    {loading && <p role="status">Loading current bundles…</p>}
    {error && <p role="alert">{errorReason === "sign-in" ? <>Your session has expired. <Link className="underline" href="/login?next=%2Fdashboard%2Fdata">Sign in again</Link>.</> : error}{" "}
      {catalogue ? "Previously loaded listings remain below. " : ""}
      {errorReason === "unconfigured" || errorReason === "sign-in" ? "" : retryBlocked ? "Please wait before reloading." : "Use Reload listings to retry."}
    </p>}
    {catalogue && <>
      {catalogue.incomplete && <p role="status" className="text-meta text-amber-800">Some bundles or catalogue details could not be shown. Listings may be incomplete; use Reload listings to try again.</p>}
      {/* A network the catalogue carries no readable bundle for is not an outage,
          and it must not read as "no bundles at all" beside a healthy grid. */}
      {catalogue.emptyNetworks.length > 0 && <p role="status" className="text-meta text-amber-800">No bundles are listed right now for {listNames(catalogue.emptyNetworks)}.</p>}
      <p className="text-meta text-ink-2">{catalogue.checkedAt ? <>Catalogue snapshot: <time dateTime={catalogue.checkedAt}>{new Date(catalogue.checkedAt).toLocaleString()}</time>.</> : "Catalogue snapshot time unavailable."} {catalogue.stale ? "Refresh delayed; these listings may have changed." : ""}</p>
      <p className="rounded-xl border border-line bg-white p-4 text-meta">Prices below are published catalogue prices, not checkout quotes. Numeric stock is not reported. {catalogue.checkoutReason}</p>
      {initialPlanId && <p className="text-meta">Choose a current bundle below; old plan links do not select a different product automatically.</p>}
      <p role="status" className="text-meta">{page?.total ?? visible.length} bundles · {sort === "high" ? "highest price first" : sort === "name" ? "name (A–Z)" : "lowest price first"}</p>
      {pending ? null : !page && plans.length === 0 ? <p>No data bundles are published right now. Use Reload listings to check again.</p>
        : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visible.map(plan => <article key={plan.id} className="rounded-xl border border-line bg-white p-4">
        <div className="flex items-center gap-3"><span className="text-meta font-semibold">{plan.network}</span></div>
        <h2 className="mt-3 text-[0.9375rem] font-semibold">{plan.name}</h2>
        <p className="mt-2 font-semibold">{money.format(plan.publishedAmountKobo / 100)}</p>
        {plan.dataType && <p className="mt-1 text-meta">{plan.dataType}</p>}
        <p className="mt-2 text-meta text-ink-2">Currently listed · stock count unavailable</p>
      </article>)}</div>}
      {page && <nav aria-label="Bundle pages" className="flex items-center gap-3">
        {offset > 0 && <button type="button" className="btn btn-ghost" disabled={loading || retryBlocked} onClick={() => setOffset(offset - 20)}>Previous bundles</button>}
        {!pending && offset + 20 < page.total && <button type="button" className="btn btn-ghost" disabled={loading || retryBlocked} onClick={() => setOffset(offset + 20)}>Next bundles</button>}
      </nav>}
      {!pending && (page || plans.length > 0) && !visible.length && <p>No matching bundles. Try another network or search.</p>}
    </>}
  </section>;
}
