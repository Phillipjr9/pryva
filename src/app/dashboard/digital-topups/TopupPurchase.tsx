"use client";
import { takeSelection } from "@/lib/payments/checkout-return";
import { ConfirmationGuide } from "@/components/purchase/ConfirmationGuide";
import { useEffect, useState } from "react";
import { CheckoutReview, CheckoutResult } from "@/components/purchase/CheckoutReview";
import Link from "next/link";
type Offer = { id: string; name: string; region: string; min: number; max: number };
type Field = { key: string; label: string; type?: "string" | "integer" | "number" | "email" | "select"; options?: { value: string; label: string }[] };
type Quote = { deliveryType?: "direct_topup" | "login_topup"; id: string; name: string; region: string; terms: string; quantity: number; fields: Field[]; amount: number; expiresAt: string };
type Attempt = { quote: Quote; requestId: string };
type Order = { id: string; reference: string; status: string };
export function TopupPurchase({ balance, userId, offers, initialProduct }: { balance?: number; userId: string; offers: Offer[]; initialProduct?: string }) {
  const storageKey = `pryva:topup-attempt:${userId}`;
  const initial = initialProduct === undefined ? offers[0] : offers.find((item) => item.id === initialProduct);
  const [selected, setSelected] = useState(initial?.id ?? "");
  const [quantity, setQuantity] = useState(String(initial?.min ?? 1));
  const [note, setNote] = useState<Record<string, string>>({});
  const [quote, setQuote] = useState<Quote | null>(null), [attempt, setAttempt] = useState<Attempt | null>(null), [order, setOrder] = useState<Order | null>(null);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState<string | null>(null);
  const offer = offers.find((item) => item.id === selected);
  useEffect(() => {
    const timer = setTimeout(() => {
      const count = takeSelection(userId)?.quantity;
      if (count && Number.isSafeInteger(count) && count > 0 && count <= 1_000_000) setQuantity(String(count));
    }, 0);
    return () => clearTimeout(timer);
  }, [userId]);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) { const old = JSON.parse(stored) as Attempt; if (old?.quote?.id && Array.isArray(old.quote.fields) && old.requestId) { // eslint-disable-next-line react-hooks/set-state-in-effect
        setAttempt(old); } }
      setReady(true);
    } catch { setMessage("Purchase recovery storage is unavailable. Please use another browser."); }
  }, [storageKey]);
  async function getQuote() {
    setBusy(true); setMessage(null); setQuote(null); setNote({});
    try {
      const response = await fetch("/api/digital/topups/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: selected, quantity: Number(quantity) }) });
      const data = await response.json();
      if (!response.ok || !data.ok) setMessage(data.error ?? "Could not get a quote."); else setQuote(data.quote as Quote);
    } catch { setMessage("Could not get a quote. Try again."); } finally { setBusy(false); }
  }
  async function submit(existing?: Attempt) {
    let current = existing;
    const activeQuote = current?.quote ?? quote;
    if (!activeQuote || activeQuote.fields.some((field) => !note[field.key]?.trim())) { setMessage("Enter all recipient details exactly as requested."); return; }
    const details: Record<string, string | number> = {};
    for (const field of activeQuote.fields) {
      const value = note[field.key].trim();
      if (field.type === "integer" || field.type === "number") {
        const pattern = field.type === "integer" ? /^-?(?:0|[1-9]\d*)$/ : /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
        const numeric = Number(value);
        if (!pattern.test(value) || !Number.isFinite(numeric) || Math.abs(numeric) > 1e15 || (field.type === "integer" && !Number.isSafeInteger(numeric))) { setMessage(`Enter a valid ${field.label}.`); return; }
        details[field.key] = numeric;
      } else details[field.key] = value;
    }
    if (!current) {
      if (Date.parse(activeQuote.expiresAt) <= Date.now()) { setMessage("This quote expired. Get a new quote."); setQuote(null); return; }
      current = { quote: activeQuote, requestId: crypto.randomUUID() };
      // Recipient identifiers are not persisted in browser storage.
      try { localStorage.setItem(storageKey, JSON.stringify(current)); } catch { setMessage("Purchase recovery storage is unavailable. Nothing was charged."); return; }
      setAttempt(current);
    }
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/digital/topups/purchase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quoteId: current.quote.id, requestId: current.requestId, note: details }) });
      const data = await response.json();
      if (data.ok && data.order?.id) { setOrder(data.order as Order); if (data.order.status === "delivered" || data.order.status === "refunded") { localStorage.removeItem(storageKey); setAttempt(null); } }
      else setMessage(`${data.error ?? "Could not confirm the purchase."} Check your orders before starting another.`);
    } catch { setMessage("The result is unknown. Recover this attempt or check your orders before buying again."); } finally { setBusy(false); }
  }
  const shown = attempt?.quote ?? quote;
  return <section className="card w-full max-w-2xl space-y-4 p-4 sm:p-6">
    {!ready ? <p className="text-meta text-ink-2">{message ?? "Preparing purchase recovery…"}</p> : null}
    {ready && !attempt && !order && offers.length === 0 ? <p role="status">No verified top-ups are available to order right now.</p> : null}
    {ready && !attempt && !order && offers.length > 0 ? <>
      <label htmlFor="topup-product" className="block text-meta font-semibold">Product and account region</label>
      {initialProduct !== undefined && !selected && <p role="status" className="text-meta text-ink-2">That product is no longer available. Select another product to continue.</p>}
      <select id="topup-product" disabled={busy} value={selected} onChange={(event) => { const item = offers.find((entry) => entry.id === event.target.value); setSelected(event.target.value); setQuantity(String(item?.min ?? 1)); setQuote(null); setNote({}); }} className="field"><option value="" disabled>Choose a product</option>{offers.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.region}</option>)}</select>
      <label htmlFor="topup-quantity" className="block text-meta font-semibold">Quantity</label>
      <input id="topup-quantity" disabled={busy} type="number" min={offer?.min ?? 1} max={offer?.max ?? 1} step="1" value={quantity} onChange={(event) => { setQuantity(event.target.value); setQuote(null); }} className="field" />
      <button type="button" disabled={busy || !selected} onClick={() => void getQuote()} className="btn btn-primary min-h-11 disabled:opacity-50">{busy ? "Checking price…" : "Get current price"}</button>
    </> : null}
    {attempt && busy && !order && <p role="status">Processing purchase…</p>}
    {ready && !busy && !order && shown ? <div className="space-y-3 border-t border-line pt-4">
      <h2 className="font-semibold">{shown.name} · {shown.region}</h2>
      <p className="text-meta text-ink-2"><strong>Restrictions:</strong> {shown.terms}</p>
      {shown.deliveryType === "login_topup" && <p className="text-meta text-ink-2">This service signs in to the account identified below. You may be asked for an account confirmation code on your order page. Never provide your password here.</p>}
      {attempt ? <p className="text-meta text-ink-2">Re-enter exactly the same recipient details to recover this purchase. Do not order again while its outcome is unknown.</p> : <p className="text-meta text-ink-2">Quote expires {new Date(shown.expiresAt).toLocaleTimeString()}. Payment comes from your wallet; verify the recipient before paying.</p>}
      {shown.fields.map((field) => <div key={field.key}><label htmlFor={`topup-${field.key}`} className="block text-meta font-semibold">{field.label}</label>{field.type === "select" ? <select id={`topup-${field.key}`} value={note[field.key] ?? ""} onChange={(event) => setNote({ ...note, [field.key]: event.target.value })} className="field"><option value="">Choose an option</option>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : <input id={`topup-${field.key}`} type={field.type === "email" ? "email" : "text"} inputMode={field.type === "integer" ? "numeric" : field.type === "number" ? "decimal" : undefined} value={note[field.key] ?? ""} maxLength={128} autoComplete="off" onChange={(event) => setNote({ ...note, [field.key]: event.target.value })} className="field" />}</div>)}
      <p className="text-meta text-ink-2">Never enter a password or verification code. Recipient details are not saved in this browser.</p>
      {attempt ? (
        <button type="button" disabled={busy} onClick={() => void submit(attempt)} className="btn btn-primary disabled:opacity-50">
          {busy ? "Processing purchase…" : "Recover purchase"}
        </button>
      ) : (
        <CheckoutReview resume={{ userId, selection: { quantity: shown.quantity }, path: `/dashboard/digital-topups?product=${encodeURIComponent(selected)}` }} expiresAt={shown.expiresAt} summary={`${shown.name} · ${shown.region} · ${shown.quantity} unit(s)`} amount={shown.amount} balance={balance} busy={busy} onConfirm={() => void submit()}>
          {shown.fields.map(field => <p className="break-words text-meta" key={field.key}>{field.label}: {field.options?.find(option => option.value === note[field.key])?.label ?? (note[field.key] || "Not entered")}</p>)}
        </CheckoutReview>
      )}
      {attempt && <><p className="text-meta text-ink-2">If no order was created and the quote expired, check your orders before starting a new quote.</p><button type="button" disabled={busy} onClick={() => { localStorage.removeItem(storageKey); setAttempt(null); setQuote(null); setNote({}); setMessage(null); }} className="text-meta font-semibold text-lav-700 underline">I checked my orders; start a new quote</button></>}
    </div> : null}
    {order && <CheckoutResult order={order} delivered="Delivery confirmed" />}
    {order?.status === "delivered" && <ConfirmationGuide kind="topup" reference={order.reference} />}
    {message && ready ? <p role="alert" className="text-meta text-rose-700">{message}</p> : null}
    <Link href="/dashboard/orders" className="text-meta text-ink-3 underline">My orders</Link>
  </section>;
}
