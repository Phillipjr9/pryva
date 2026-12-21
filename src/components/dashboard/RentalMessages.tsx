"use client";
import { useEffect, useState } from "react";

type Message = { time: number; sender: string | null; text: string };
export function RentalMessages({ orderId, expires }: { orderId: string; expires: number }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!messages) return;
    const hide = () => setMessages(null);
    const timer = setTimeout(hide, Math.min(30_000, expires - Date.now()));
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
    };
  }, [messages, expires]);
  async function show() {
    if (messages) return setMessages(null);
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/orders/${orderId}/messages`, { method: "POST", cache: "no-store", redirect: "error" });
      if (response.status === 429) return setError("Wait 30 seconds before checking again.");
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!document.hidden && Date.now() < expires) setMessages(data.messages);
    } catch { setError("Message history unavailable. Check the rental status or try again later."); }
    finally { setBusy(false); }
  }
  return <section className="card space-y-3 p-4 text-meta">
    <h2 className="text-base font-semibold">Rental messages</h2>
    <p>Up to 20 recent messages with verified timestamps for this rental. Hidden after 30 seconds.</p>
    <button className="btn btn-ghost" type="button" disabled={busy} aria-expanded={!!messages} onClick={show}>{busy ? "Checking…" : messages ? "Hide messages" : "Show messages"}</button>
    {error && <p role="alert">{error}</p>}
    {messages?.length === 0 && <p role="status">No dated messages available for this rental.</p>}
    {messages?.map((message, index) => <article key={index} className="break-words border-t border-line pt-3">
      <p className="text-ink-3">{message.sender || "Unknown sender"} · {new Date(message.time).toLocaleString()}</p>
      <p className="whitespace-pre-wrap">{message.text}</p>
    </article>)}
  </section>;
}
