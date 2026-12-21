"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { issues, remedies } from "@/lib/support/order-issues";

export function OrderReport({ orderId, refunded }: { orderId: string; refunded: boolean }) {
  const router = useRouter();
  const [issue, setIssue] = useState<keyof typeof issues>("missing");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return <details className="mt-4 rounded-xl border border-line p-3 text-sm">
    <summary className="cursor-pointer font-semibold text-lav-700">Report a problem</summary>
    <form className="mt-3 space-y-3" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const remedy = new FormData(event.currentTarget).get("remedy");
      setBusy(true); setFailed(false);
      try {
        const response = await fetch("/api/support/tickets", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, issue, remedy }) });
        const data = await response.json();
        if (!response.ok || typeof data.ticketId !== "string" || !/^[a-f0-9-]{36}$/i.test(data.ticketId)) throw new Error();
        router.push(`/dashboard/support/${data.ticketId}`);
      } catch { setFailed(true); setBusy(false); }
    }}>
      <label className="block">What happened?
        <select className="mt-1 block w-full rounded-lg border border-line p-2" value={issue} disabled={busy} onChange={e => setIssue(e.target.value as keyof typeof issues)}>
          {Object.entries(issues).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <p className="text-meta text-ink-2">{issues[issue][1]}</p>
      <label className="block">How can we help?
        <select name="remedy" disabled={busy} className="mt-1 block w-full rounded-lg border border-line p-2">
          {Object.entries(remedies).filter(([key]) => !refunded || key === "help").map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <p className="text-meta text-ink-2">Your order reference is attached automatically. A person will review your request. Refunds and replacements are not automatic. If a report is open, add details there. Never share passwords or verification codes.</p>
      {failed && <p role="alert">Couldn’t open the report. Try again or use Get order help.</p>}
      <button disabled={busy} className="btn btn-primary">{busy ? "Opening…" : "Open support report"}</button>
    </form>
  </details>;
}
