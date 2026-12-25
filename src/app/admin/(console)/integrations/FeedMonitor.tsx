"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";


type Feeds = { id: string; name: string; scope: string; configured: boolean; balance: boolean; refresh: boolean; published: string | null; status: string }[];
export function FeedMonitor({ feeds, disabled }: { feeds: Feeds; disabled: boolean }) {
  const router = useRouter();
  const [updating, startTransition] = useTransition();
  const [filter, setFilter] = useState("all");
  const [pending, setPending] = useState("");
  const [results, setResults] = useState<Record<string, string>>({});
  const reload = () => startTransition(() => router.refresh());
  async function check(id: string, action: "balance" | "refresh" | "offers" | "us-whatsapp" | "wallet" | "sms4" | "sms5" | "travel" | "otp5" | "otp6") {
    const key = `${id}:${action}`;
    setPending(key);
    let message = "Check unavailable. Try again later.";
    try {
      const response = await fetch(`/api/admin/integrations/check?feed=${id}&action=${action}`, { method: "POST", redirect: "error" });
      const data = await response.json();
      if (typeof data.message === "string") message = data.message;
      if (response.ok || response.status === 502) reload();
    } catch { /* Never render raw upstream errors. */ }
    setResults(previous => ({ ...previous, [key]: `${message} · ${new Date().toLocaleTimeString()}` }));
    setPending("");
  }
  const statuses = [...new Set(feeds.map(feed => feed.status))];
  return <section className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <label className="text-meta font-semibold">Catalogue status
        <select value={filter} onChange={e => setFilter(e.target.value)} className="field mt-1 block font-normal">
          <option value="all">All feeds ({feeds.length})</option>
          {[...new Set([...statuses, ...(filter === "all" ? [] : [filter])])].map(status => <option key={status} value={status}>{status} ({feeds.filter(f => f.status === status).length})</option>)}
        </select>
      </label>
      <button className="btn btn-ghost" disabled={updating || !!pending} onClick={reload}>{updating ? "Reading…" : "Reload saved status"}</button>
    </div>
    <p className="text-meta text-ink-2">{disabled ? "Live checks are disabled in this environment." : "Balance checks contact the provider. Refresh checks reuse fresh data and request updates only when due. Rental checks include email listings."}</p>
    <div className="grid gap-3 md:grid-cols-2">
      {feeds.filter(feed => filter === "all" || feed.status === filter).map(feed => (
        <article key={feed.id} className="card space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><p className="text-meta font-semibold text-lav-700">{feed.name}</p><h2 className="font-semibold text-ink">{feed.scope}</h2></div>
            <span className={`rounded-full px-3 py-1 text-meta font-medium ${feed.status === "Fresh" ? "bg-emerald-50 text-emerald-800" : ["Store unavailable", "Retry cooldown"].includes(feed.status) ? "bg-amber-50 text-amber-900" : "bg-lav-50 text-lav-800"}`}>{feed.status}</span>
          </div>
          <p className="text-meta text-ink-2">Last published: {feed.published ? <time dateTime={feed.published}>{new Date(feed.published).toUTCString()}</time> : "—"}</p>
          {feed.configured && !disabled && <div className="flex flex-wrap gap-2">
            {feed.id === "rentals" && <button disabled={!!pending || updating} onClick={() => check(feed.id, "otp5")} className="btn btn-ghost">
              {pending === "rentals:otp5" ? "Checking…" : "Check US SMS OTP 5"}
            </button>}
            {feed.id === "rentals" && <button disabled={!!pending || updating} onClick={() => check(feed.id, "otp6")} className="btn btn-ghost">
              {pending === "rentals:otp6" ? "Checking…" : "Check Nigeria SMS OTP 6"}
            </button>}
            {feed.id === "rentals" && <button disabled={!!pending || updating} onClick={() => check(feed.id, "travel")} className="btn btn-ghost">
              {pending === "rentals:travel" ? "Checking…" : "Check Travel eSIM"}
            </button>}
            {feed.id === "rentals" && (["sms4", "sms5"] as const).map(engine =>
              <button key={engine} disabled={!!pending || updating} onClick={() => check(feed.id, engine)} className="btn btn-ghost">
                {pending === `rentals:${engine}` ? "Checking…" : `Check ${engine.toUpperCase()} rentals`}
              </button>)}
            {feed.id === "rentals" && <button disabled={!!pending || updating} onClick={() => check(feed.id, "wallet")} className="btn btn-ghost">
              {pending === "rentals:wallet" ? "Checking…" : "Compare wallet balances"}
            </button>}
            {feed.id === "otp" && <button disabled={!!pending || updating} onClick={() => check(feed.id, "offers")} className="btn btn-ghost">
              {pending === "otp:offers" ? "Checking…" : "Check Nigeria SMS offers"}
            </button>}
            {feed.id === "otp" && <button disabled={!!pending || updating} onClick={() => check(feed.id, "us-whatsapp")} className="btn btn-ghost">
              {pending === "otp:us-whatsapp" ? "Checking…" : "Check US WhatsApp"}
            </button>}
            {(["balance", "refresh"] as const).map(action => feed[action] && (
              <button key={action} disabled={!!pending || updating} onClick={() => check(feed.id, action)} className="btn btn-ghost disabled:opacity-50">
                {pending === `${feed.id}:${action}` ? "Checking…" : action === "balance" ? "Check balance" : "Refresh if due"}
              </button>
            ))}
          </div>}
          <div role="status" className="text-meta text-ink-2">
            <p className="whitespace-pre-line">{results[`${feed.id}:otp5`]}</p>
            <p className="whitespace-pre-line">{results[`${feed.id}:otp6`]}</p>
            <p className="whitespace-pre-line">{results[`${feed.id}:travel`]}</p>
            <p className="whitespace-pre-line">{results[`${feed.id}:sms4`]}</p>
            <p className="whitespace-pre-line">{results[`${feed.id}:sms5`]}</p>
            <p className="whitespace-pre-line">{results[`${feed.id}:wallet`]}</p>
            <p className="whitespace-pre-line" aria-live="polite">{results[`${feed.id}:offers`]}</p>
            <p className="whitespace-pre-line" aria-live="polite">{results[`${feed.id}:us-whatsapp`]}</p>
            <p className="font-semibold">{results[`${feed.id}:balance`]}</p>
            <p>{results[`${feed.id}:refresh`]}</p>
          </div>
        </article>
      ))}
    </div>
  </section>;
}

export function LiveBalanceCheck({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function check() {
    setBusy(true);
    setResult("");
    try {
      const response = await fetch(`/api/admin/integrations/check?feed=${encodeURIComponent(id)}&action=balance`, { method: "POST", redirect: "error" });
      const data = await response.json();
      setResult(typeof data.message === "string" ? data.message : "Check unavailable");
      if (response.ok || response.status === 502) router.refresh();
    } catch { setResult("Live check failed"); }
    finally { setBusy(false); }
  }
  return <div className="mt-2">
    <button type="button" disabled={busy} className="btn btn-ghost" onClick={check}>{busy ? "Checking…" : "Check live balance"}</button>
    <p role="status">{result}</p>
  </div>;
}
