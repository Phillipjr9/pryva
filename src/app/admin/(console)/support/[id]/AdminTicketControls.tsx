"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { SUPPORT_PRIORITIES, SUPPORT_STATUSES, SUPPORT_STATUS_LABELS } from "@/lib/support/ai-support/types";
import { Loader2 } from "@/components/icons";

const CANNED_MACROS = [
  {
    label: "eSIM Setup & QR",
    text: "We have re-verified your eSIM order. Please ensure your device is eSIM-compatible and carrier-unlocked. Navigate to Dashboard → eSIM to view your QR code or SM-DP+ manual activation details. Ensure you are connected to WiFi before scanning the profile.",
  },
  {
    label: "Bank Top-up Delay",
    text: "We have checked the payment gateway for your wallet deposit reference. If funds were debited from your bank, please allow 15–30 minutes for interbank settlement. If it remains uncredited, reply with the session ID / reference from your bank receipt so we can trace it immediately.",
  },
  {
    label: "OTP Number Refund",
    text: "Virtual verification numbers that do not receive an SMS code within the active countdown timer automatically expire with 100% full refund credited back to your wallet balance. You can review the refunded credit anytime in Wallet → History.",
  },
  {
    label: "Residential Proxy Setup",
    text: "To connect to your residential proxy, copy your host, port, username, and password from Dashboard → Proxies. Make sure you select the correct protocol (HTTP/HTTPS or SOCKS5) matching your client application settings.",
  },
  {
    label: "Priority Resolution Apology",
    text: "Thank you for reaching out and we sincerely apologize for the inconvenience. A senior specialist has reviewed your case and we are prioritizing resolution for you.",
  },
];

/**
 * Reply, or move the ticket.
 *
 * Closing is explicit; saving a reply alone does not imply the issue is solved.
 */
export function AdminTicketControls({
  ticketId,
  status,
  priority,
}: {
  ticketId: string;
  status: string;
  priority: string;
}) {
  const router = useRouter();
  const [reply, setReply] = useState("");
  const [currentStatus, setCurrentStatus] = useState(status);
  const [nextStatus, setNextStatus] = useState(status);
  const [nextPriority, setNextPriority] = useState(priority);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function applyMacro(text: string) {
    setReply((current) => (current ? `${current}\n\n${text}` : text));
  }

  async function save(targetStatus: string, includeReply: boolean) {
    if (pending) return;
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/admin/support/${ticketId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: targetStatus, priority: nextPriority, ...(includeReply && reply.trim() ? { reply: reply.trim() } : {}) }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; status?: string; error?: string };
      if (!response.ok || !data.ok || !data.status) {
        setError(data.error ?? "That did not save.");
        return;
      }
      if (includeReply) setReply("");
      setCurrentStatus(data.status);
      setNextStatus(data.status);
      setSaved(true);
      router.refresh();
    } catch {
      setError("Network hiccup. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(nextStatus, true);
  }

  return (
    <form onSubmit={submit} className="rounded-[1.5rem] border border-line bg-[#fffdfa] p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream/40 p-3">
        <p className="text-meta leading-relaxed text-ink-2">{currentStatus === "closed" ? "This conversation is closed. The customer can start a new conversation, or you can reopen this one." : "Finished helping? Close the conversation to remove it from the active queue."}</p>
        {currentStatus === "closed" ? <button type="button" disabled={pending} onClick={() => void save("open", false)} className="min-h-11 shrink-0 rounded-xl border border-line bg-white px-4 text-[0.8125rem] font-semibold text-ink hover:border-lav-300 disabled:opacity-50">Reopen conversation</button> : <button type="button" disabled={pending} onClick={() => void save("closed", true)} className="min-h-11 shrink-0 rounded-xl bg-ink px-4 text-[0.8125rem] font-semibold text-white hover:bg-ink-2 disabled:opacity-50">{pending ? "Saving…" : reply.trim() ? "Send reply & close" : "Close conversation"}</button>}
      </div>

      <div className="mb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="admin-reply" className="text-[0.875rem] font-semibold text-ink">
            Reply on this ticket
          </label>
          <span className="text-micro font-medium text-ink-3">Quick macros:</span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {CANNED_MACROS.map((macro) => (
            <button
              key={macro.label}
              type="button"
              onClick={() => applyMacro(macro.text)}
              disabled={pending}
              className="rounded-lg border border-line bg-white px-2.5 py-1 text-micro font-medium text-ink-2 hover:border-lav-300 hover:bg-lav-50/50 hover:text-lav-900 disabled:opacity-50 transition-colors"
            >
              + {macro.label}
            </button>
          ))}
        </div>
      </div>

      <textarea
        id="admin-reply"
        value={reply}
        onChange={(event) => setReply(event.target.value)}
        rows={4}
        maxLength={8000}
        className="field mt-2 w-full resize-y"
        placeholder="What the customer should read. Leave empty to only change the state."
        disabled={pending}
      />

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-micro font-medium text-ink-2">
          Status
          <select
            value={nextStatus}
            onChange={(event) => setNextStatus(event.target.value)}
            className="field mt-1 w-full"
            disabled={pending}
          >
            {SUPPORT_STATUSES.map((option) => (
              <option key={option} value={option}>
                {SUPPORT_STATUS_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-micro font-medium text-ink-2">
          Priority
          <select
            value={nextPriority}
            onChange={(event) => setNextPriority(event.target.value)}
            className="field mt-1 w-full"
            disabled={pending}
          >
            {SUPPORT_PRIORITIES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? <p role="alert" className="mt-2 text-[0.8125rem] font-medium text-rose-700">{error}</p> : null}
      {saved ? <p role="status" className="mt-2 text-[0.8125rem] font-medium text-emerald-700">{currentStatus === "closed" ? "Conversation closed." : "Changes saved."}</p> : null}

      <button
        type="submit"
        disabled={pending}
        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-ink px-4 py-2 text-[0.8125rem] font-semibold text-white hover:bg-ink-2 disabled:opacity-50"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {pending ? "Saving…" : reply.trim() ? "Send reply & save" : "Save changes"}
      </button>
    </form>
  );
}
