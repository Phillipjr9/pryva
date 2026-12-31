"use client";
import Link from "next/link";
import { WalletSummary } from "@/components/purchase/CheckoutReview";
import { takeSelection } from "@/lib/payments/checkout-return";
import { ConfirmationGuide } from "@/components/purchase/ConfirmationGuide";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { useEffect, useMemo, useState } from "react";

type Plan = { id: string; label: string; quantity: number; priceNgn: number };
type Country = { code: string; name: string; states: string[] };
type Slot = { id: string; country: string; state: string | null; status: string; expiresAt: string | null; orderId: string; reference: string };
type Catalogue = { plans: Plan[]; countries: Country[]; expiryHours: number };
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });

export function ProxyShop({ manageOnly = false, wallet }: { manageOnly?: boolean; wallet?: { userId: string; balance: number } } = {}) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [catalogueError, setCatalogueError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [purchaseReference, setPurchaseReference] = useState<string>();
  const [slots, setSlots] = useState<Slot[]>([]);
  const [planId, setPlanId] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [state, setState] = useState("Random");
  const [proxyType, setProxyType] = useState<2 | 3>(2);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [credentials, setCredentials] = useState<Record<string, { host: string; port: number; username: string; password: string; url: string }>>({});
  const selectedPlan = catalogue?.plans.find((plan) => plan.id === planId) ?? null;
  const selectedCountry = catalogue?.countries.find((country) => country.code === countryCode) ?? null;
  const states = useMemo(() => selectedCountry?.states ?? [], [selectedCountry]);

  const [totals, setTotals] = useState<{ available: number; active: number } | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [slotError, setSlotError] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!slots.some(slot => slot.expiresAt)) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [slots]);
  useEffect(() => {
    if (!Object.keys(credentials).length) return;
    const hide = () => setCredentials({});
    const timer = setTimeout(hide, 30_000);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
    };
  }, [credentials]);
  async function loadSlots(offset = 0, signal?: AbortSignal) {
    try {
      const response = await fetch(`/api/proxies/orders${offset ? `?offset=${offset}` : ""}`, { cache: "no-store", signal });
      const body = await response.json();
      if (!response.ok || !Array.isArray(body.slots)) throw new Error();
      if (signal?.aborted) return;
      setNow(Date.now());
      setSlotError(false);
      setTotals({ available: body.available, active: body.active });
      setSlots(previous => offset ? [...new Map([...previous, ...body.slots].map(slot => [slot.id, slot])).values()] : body.slots);
      setNext(body.next ?? null);
    } catch { if (!signal?.aborted) setSlotError(true); }
  }
  useEffect(() => {
    let active = true;
    if (!manageOnly) fetch("/api/proxies/plans", { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Proxy plans are unavailable.");
      return body as Catalogue;
    }).then((data) => {
      if (!active) return;
      setCatalogue(data);
      const saved = wallet?.userId && takeSelection(wallet.userId);
      if (saved) {
        const plan = data.plans.find(entry => entry.id === saved.product);
        const destination = data.countries.find(entry => entry.code === saved.country);
        if (!plan || !destination || !saved.region || !destination.states.includes(saved.region) || (saved.format !== 2 && saved.format !== 3)) {
          setError("Your previous selection is unavailable. Choose a new plan and destination.");
          return;
        }
        setPlanId(plan.id);
        setCountryCode(destination.code);
        setState(saved.region);
        setProxyType(saved.format);
        return;
      }
      setPlanId(data.plans[0]?.id ?? "");
      const country = data.countries.find((entry) => entry.code === "NG") ?? data.countries[0];
      setCountryCode(country?.code ?? "");
      setState(country?.states.includes("Random") ? "Random" : country?.states[0] ?? "");
    }).catch((reason: unknown) => { if (active) setCatalogueError(reason instanceof Error ? reason.message : "Could not load proxy plans."); });
    return () => { active = false; };
  }, [wallet?.userId, manageOnly, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    const initialLoad = setTimeout(() => void loadSlots(0, controller.signal), 0);
    return () => { clearTimeout(initialLoad); controller.abort(); };
  }, [wallet?.userId, manageOnly]);

  async function purchase() {
    if (!selectedPlan || !selectedCountry) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/proxies/purchase", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: selectedPlan.id, country: selectedCountry.code, state, proxyType, requestId: crypto.randomUUID(), expectedPriceNgn: selectedPlan.priceNgn }),
      });
      const body = await response.json();
      if (!response.ok && response.status !== 202) throw new Error(body.error || "Purchase could not be confirmed.");
      setPurchaseReference(body.order?.status === "active" ? body.order.reference : undefined);
      setMessage(body.order?.status === "active" ? "Proxy order placed. Extract each slot to activate it and view credentials." : "Your order needs reconciliation. Check Orders; do not submit another purchase.");
      await loadSlots();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Purchase could not be confirmed."); }
    finally { setBusy(false); }
  }

  async function extract(slotId: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/proxies/orders/${encodeURIComponent(slotId)}/extract`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Credentials could not be retrieved.");
      setCredentials(document.hidden ? {} : { [slotId]: body.slot.credentials });
      await loadSlots();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Credentials could not be retrieved."); }
    finally { setBusy(false); }
  }

  async function reveal(slotId: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/proxies/orders/${encodeURIComponent(slotId)}/reveal`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Credentials could not be retrieved.");
      if (body.slot?.credentials) setCredentials(document.hidden ? {} : { [slotId]: body.slot.credentials });
      else setError("This slot does not currently have active credentials.");
      await loadSlots();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Credentials could not be retrieved."); }
    finally { setBusy(false); }
  }

  return <div className="space-y-6">
    {!manageOnly && <><ServiceHeader icon={<ServiceIcon service="proxies" size="sm" decorative />} title="Residential proxies">
      Choose a live plan, country and proxy format. Each purchased IP is a slot; extract it to activate and receive its credentials. Access lasts up to {catalogue?.expiryHours ?? 6} hours after extraction. Your wallet is charged at purchase, not extraction. Stopping a slot does not refund it.
    </ServiceHeader>
    <section className="rounded-2xl border border-line bg-white p-5 sm:p-7">
      {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-meta text-rose-800">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-meta text-emerald-800">{message}</p>}
      {!catalogue && catalogueError ? <div role="alert" className="rounded-xl bg-cream p-4">
        <p className="font-semibold text-ink">Plans could not be loaded</p>
        <p className="mt-1 text-meta text-ink-2">{catalogueError} You have not been charged.</p>
        <button type="button" className="btn btn-ghost mt-3" onClick={() => { setCatalogueError(""); setAttempt((count) => count + 1); }}>Try again</button>
      </div> : !catalogue ? (
        <div className="space-y-4 py-4" role="status">
          <div className="flex items-center gap-2 text-sm font-medium text-lav-800">
            <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-lav-300 border-t-lav-700" aria-hidden="true" />
            <span>Loading current plans…</span>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 animate-pulse" aria-hidden="true">
            <div className="h-12 rounded-xl bg-cream/70" />
            <div className="h-12 rounded-xl bg-cream/70" />
            <div className="h-12 rounded-xl bg-cream/70" />
            <div className="h-12 rounded-xl bg-cream/70" />
          </div>
        </div>
      ) : <div className="mt-6 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="text-meta font-medium">Plan<select className="mt-1 block w-full rounded-xl border border-line bg-white p-3" value={planId} onChange={(event) => setPlanId(event.target.value)}>{!planId && <option value="">Choose a plan</option>}{catalogue.plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.label} · {plan.quantity} IP{plan.quantity === 1 ? "" : "s"} · {money.format(plan.priceNgn)}</option>)}</select></label>
        <label className="text-meta font-medium">Country<select className="mt-1 block w-full rounded-xl border border-line bg-white p-3" value={countryCode} onChange={(event) => { const nextCode = event.target.value; const nextCountry = catalogue.countries.find((entry) => entry.code === nextCode); setCountryCode(nextCode); setState(nextCountry?.states.includes("Random") ? "Random" : nextCountry?.states[0] ?? ""); }}>{!countryCode && <option value="">Choose a country</option>}{catalogue.countries.map((country) => <option key={country.code} value={country.code}>{country.name} ({country.code})</option>)}</select></label>
        <label className="text-meta font-medium">State / region<select className="mt-1 block w-full rounded-xl border border-line bg-white p-3" value={state} onChange={(event) => setState(event.target.value)}>{states.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
        <label className="text-meta font-medium">Connection format<select className="mt-1 block w-full rounded-xl border border-line bg-white p-3" value={proxyType} onChange={(event) => setProxyType(Number(event.target.value) as 2 | 3)}><option value={2}>HTTP / HTTPS · host:port:user:pass</option><option value={3}>SOCKS5 · user:pass@host:port</option></select></label>
        {wallet && selectedPlan && selectedCountry && <div className="sm:col-span-2">
          <WalletSummary amount={selectedPlan.priceNgn} balance={wallet.balance} resume={{ userId: wallet.userId, path: "/dashboard/proxies", selection: { product: planId, country: countryCode, region: state, format: proxyType } }} />
        </div>}
        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cream p-4"><div><p className="font-semibold">{selectedPlan ? money.format(selectedPlan.priceNgn) : "—"}</p><p className="text-meta text-ink-2">Final price shown before checkout; each IP slot activates only when extracted.</p></div><button type="button" disabled={busy || !selectedPlan || !selectedCountry || (!!wallet && wallet.balance < selectedPlan.priceNgn)} onClick={purchase} className="w-full rounded-xl bg-lav-700 px-5 py-3 text-sm sm:w-auto font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Working…" : "Buy proxy"}</button></div>
      </div>}
    </section></>}
    <section id="slots" className="scroll-mt-24 space-y-3">
      <h2 className="text-xl font-semibold">Your proxy slots</h2>
      {slotError ? <p role="alert">Could not refresh your slots. Check Orders before buying again.</p> : totals ? <p className="text-meta">At last refresh: {totals.available} unused · {totals.active} active</p> : (
        <div className="flex items-center gap-2 text-meta text-ink-3">
          <span className="inline-block size-3 animate-spin rounded-full border-2 border-lav-300 border-t-lav-700" aria-hidden="true" />
          <span>Loading slots…</span>
        </div>
      )}
      <button className="btn btn-ghost" disabled={busy} onClick={() => void loadSlots()}>Refresh slots</button>
      {slots.some(slot => slot.status === "purchased" || slot.status === "active") && <ConfirmationGuide kind="proxies" reference={purchaseReference} compact />}
      {!slots.length && totals && !slotError ? <p className="rounded-xl border border-line bg-white p-4 text-meta text-ink-2">No proxy slots yet.</p> : slots.map((slot) => {
        const expired = slot.expiresAt && !(Date.parse(slot.expiresAt) > now);
        const status = expired ? "expired" : slot.status;
        const credential = status === "active" && credentials[slot.id];
        return <article key={slot.id} className="rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold">{slot.country}{slot.state ? ` · ${slot.state}` : ""} · {status}</p><p className="text-meta text-ink-2 [overflow-wrap:anywhere]">Order {slot.reference}{slot.expiresAt ? ` · expires ${new Date(slot.expiresAt).toLocaleString()}` : ""}</p></div>
            {status === "purchased" ? <button type="button" disabled={busy} onClick={() => extract(slot.id)} className="rounded-lg bg-lav-700 px-4 py-2 text-meta font-semibold text-white disabled:opacity-50">Extract credentials</button> : credential ? <button className="btn btn-ghost" onClick={() => setCredentials({})}>Hide credentials</button> : status === "active" ? <button type="button" disabled={busy} onClick={() => reveal(slot.id)} className="rounded-lg border border-line px-4 py-2 text-meta font-semibold disabled:opacity-50">Reveal credentials</button> : null}
          </div>
          <Link prefetch={false} href={`/dashboard/orders/${slot.orderId}#order-help`} className="text-meta font-semibold text-lav-700">Get order help</Link>
          {credential && <p className="text-meta">Credentials hide after 30 seconds.</p>}
          {credential && <dl className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-3 text-meta sm:grid-cols-2"><div><dt className="text-ink-3">Host</dt><dd className="break-all font-mono">{credential.host}</dd></div><div><dt className="text-ink-3">Port</dt><dd className="font-mono">{credential.port}</dd></div><div><dt className="text-ink-3">Username</dt><dd className="break-all font-mono">{credential.username}</dd></div><div><dt className="text-ink-3">Password</dt><dd className="break-all font-mono">{credential.password}</dd></div><div className="sm:col-span-2"><dt className="text-ink-3">Connection string</dt><dd className="break-all font-mono">{credential.url}</dd></div></dl>}
        </article>;
      })}
      {next !== null && <button className="btn btn-ghost" disabled={busy} onClick={() => void loadSlots(next)}>Load more slots</button>}
    </section>
  </div>;
}
