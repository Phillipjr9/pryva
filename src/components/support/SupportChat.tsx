"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { AssistantPresence, type PresenceState } from "@/components/support/AssistantPresence";
import { SupportStatusPill } from "@/components/support/SupportStatusPill";
import { AlertCircle, Bell, Loader2, Send, Sparkle, User } from "@/components/icons";

/**
 * Synthesizes a soft, pleasant notification chime for incoming agent replies.
 */
function playNotificationChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5

    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(ctx.currentTime);
    osc1.stop(ctx.currentTime + 0.1);
    osc2.start(ctx.currentTime + 0.08);
    osc2.stop(ctx.currentTime + 0.35);
  } catch {
    // Ignore audio permission or playback errors safely
  }
}

/**
 * The support conversation.
 *
 * It used to be a form that answered once and replaced itself. Pressing "Ask
 * something else" threw the exchange away, a follow-up had nowhere to go, and on a
 * ticket the reply only appeared after a server refresh — so the honest reading of
 * that screen was "the assistant is not interacting with me".
 *
 * This is a transcript that stays: what you typed appears immediately, the
 * assistant's answer lands underneath it, and the next question is a message in the
 * same conversation. Both entry points use it — the empty one on `/dashboard/support`
 * and the seeded one on a ticket — because two implementations of the same
 * conversation is how one of them ends up silent again.
 *
 * What it deliberately does not do: invent an answer. If the engine cannot tell
 * what is wrong, the reply says so and the thread is handed to a person; the chat
 * shows that sentence as it was written.
 */

export type ChatRole = "customer" | "assistant" | "admin" | "system";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  body: string;
  createdAt: string;
  /** An optimistic bubble that has not been confirmed by the server yet. */
  pending?: boolean;
};

type Reply = {
  ok?: boolean;
  ticketId?: string;
  reply?: string | null;
  status?: string;
  outcome?: string;
  fixed?: boolean;
  error?: string;
};

const BUBBLE_BASE = "w-full max-w-[46rem] rounded-2xl px-4 py-3";

/**
 * A question carried in the URL fragment, e.g. `/dashboard/support#ask=…`.
 *
 * The fragment deliberately is not a query parameter: the support page reads
 * the customer's tickets from the session, and a query parameter on that page
 * is how a crafted link ends up selecting somebody else's data. A fragment is
 * never sent to the server, so the worst it can do is prefill this composer —
 * nothing leaves the browser until the customer presses send.
 */
export function draftFromHash(hash: string): string {
  if (!hash.startsWith("#ask=")) return "";
  try {
    return decodeURIComponent(hash.slice(5)).trim().slice(0, 200);
  } catch {
    return "";
  }
}

function localMessage(role: ChatRole, body: string): ChatMessage {
  return {
    id: `local-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    body,
    createdAt: new Date().toISOString(),
  };
}

function timeOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Bubble({ message, textOnly }: { message: ChatMessage; textOnly: boolean }) {
  const mine = message.role === "customer";
  const assistant = message.role === "assistant";
  const admin = message.role === "admin";

  if (message.role === "system") {
    return (
      <p className="mx-auto max-w-[46rem] rounded-xl border border-dashed border-line bg-cream/50 px-3 py-2 text-center text-meta text-ink-2">
        {message.body}
      </p>
    );
  }

  return (
    <div
      className={`${BUBBLE_BASE} ${
        mine
          ? "ml-auto rounded-br-md bg-ink text-white"
          : assistant
            ? "mr-auto rounded-bl-md border border-lav-200 bg-lav-50/60"
            : "mr-auto rounded-bl-md border border-line bg-[#fffdfa]"
      }`}
    >
      <div className="flex items-center gap-1.5">
        {assistant ? (
          <>
            {!textOnly && <Sparkle className="h-3.5 w-3.5 text-lav-700" />}
            <span className="text-micro font-semibold text-lav-800">PryvaLogs assistant</span>
          </>
        ) : admin ? (
          <>
            {!textOnly && <User className="h-3.5 w-3.5 text-ink-2" />}
            <span className="text-micro font-semibold text-ink">PryvaLogs support team</span>
          </>
        ) : (
          <span className="text-micro font-semibold text-white/80">You</span>
        )}
        <span className={mine ? "text-micro text-white/60" : "text-micro text-ink-3"}>· {timeOf(message.createdAt)}</span>
        {message.pending ? <span className="text-micro text-white/60">· sending…</span> : null}
      </div>
      <div
        className={`mt-1.5 whitespace-pre-line text-[0.875rem] leading-relaxed ${
          mine ? "text-white/90" : "text-ink-2"
        }`}
      >
        {message.body}
      </div>
    </div>
  );
}

export function SupportChat({
  ticketId: initialTicketId = null,
  initialMessages = [],
  examples = [],
  closed = false,
  escalated: initiallyEscalated = false,
  compact = false,
  textOnly = false,
}: {
  ticketId?: string | null;
  initialMessages?: ChatMessage[];
  examples?: string[];
  closed?: boolean;
  escalated?: boolean;
  /** Keep the composer reachable inside the small floating support panel. */
  compact?: boolean;
  /** Hide illustrations and glyphs on the customer dashboard. */
  textOnly?: boolean;
}) {
  const router = useRouter();
  const [ticketId, setTicketId] = useState<string | null>(initialTicketId);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presence, setPresence] = useState<PresenceState>("idle");
  const [status, setStatus] = useState<string | null>(null);
  const [escalated, setEscalated] = useState(initiallyEscalated);
  const [escalating, setEscalating] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [newReplyNotice, setNewReplyNotice] = useState<string | null>(null);
  const messageId = useId();
  const logRef = useRef<HTMLDivElement | null>(null);
  const initialTitleRef = useRef<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const question = draftFromHash(window.location.hash);
    // Reading a browser-only value once after mount is what an effect is for;
    // reading it during render would make the server and client disagree.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (question) setDraft((current) => current || question);
  }, []);

  useEffect(() => {
    function resetDocTitle() {
      if (!document.hidden && initialTitleRef.current) {
        document.title = initialTitleRef.current;
        initialTitleRef.current = null;
      }
    }
    document.addEventListener("visibilitychange", resetDocTitle);
    window.addEventListener("focus", resetDocTitle);
    return () => {
      document.removeEventListener("visibilitychange", resetDocTitle);
      window.removeEventListener("focus", resetDocTitle);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    // Only scroll the transcript itself. scrollIntoView also scrolls ancestors,
    // which used to shift the floating panel and the page as soon as it opened.
    const log = logRef.current;
    if (log && (messages.length > 0 || sending)) log.scrollTop = log.scrollHeight;
  }, [messages.length, sending]);

  // Gentle background polling for human operator replies and live status changes
  useEffect(() => {
    if (!ticketId || closed || status === "closed") return;

    let cancelled = false;
    const interval = setInterval(async () => {
      if (document.hidden) return;

      try {
        const res = await fetch(`/api/support/tickets/${ticketId}`, {
          headers: { "Cache-Control": "no-cache" },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => null);
        if (!data || !Array.isArray(data.messages)) return;

        if (data.ticket?.status && typeof data.ticket.status === "string") {
          setStatus(data.ticket.status);
          if (data.ticket.status === "escalated") setEscalated(true);
        }

        setMessages((current) => {
          const serverMessages: ChatMessage[] = data.messages.map((m: { id: string; role: ChatRole; body: string; createdAt: string }) => ({
            id: m.id,
            role: m.role,
            body: m.body,
            createdAt: m.createdAt,
          }));

          const pendingMessages = current.filter((m) => m.pending);
          const nonPending = current.filter((m) => !m.pending && !m.id.startsWith("local-"));
          const hasDifferentCount = nonPending.length !== serverMessages.length;
          const lastServerMsgId = serverMessages[serverMessages.length - 1]?.id;
          const lastCurrentMsgId = nonPending.slice(-1)[0]?.id;

          if (hasDifferentCount || lastServerMsgId !== lastCurrentMsgId) {
            // Check if there are newly arrived non-customer replies
            const newIncoming = serverMessages.filter(
              (m) => m.role !== "customer" && !current.some((c) => c.id === m.id),
            );
            if (newIncoming.length > 0) {
              if (soundEnabled) {
                playNotificationChime();
              }
              if (document.hidden) {
                if (!initialTitleRef.current) initialTitleRef.current = document.title;
                document.title = "(1) New reply · Support";
              }
              setNewReplyNotice("New reply from support team");
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              toastTimerRef.current = setTimeout(() => {
                setNewReplyNotice(null);
              }, 6000);
            }
            return [...serverMessages, ...pendingMessages];
          }
          return current;
        });
      } catch {
        // Silently ignore transient network drops during background polling
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [ticketId, closed, status, soundEnabled]);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (sending || text.length < 2) return;

    const optimistic = { ...localMessage("customer", text), pending: true };
    setMessages((current) => [...current, optimistic]);
    setDraft("");
    setError(null);
    setSending(true);
    setPresence("thinking");

    try {
      const response = await fetch(
        ticketId ? `/api/support/tickets/${ticketId}` : "/api/support/tickets",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as Reply;

      if (!response.ok || !data.ok) {
        if (data.status === "closed") setStatus("closed");
        throw new Error(data.error ?? "That did not send. Please try again.");
      }

      const createdId = typeof data.ticketId === "string" ? data.ticketId : null;
      if (createdId && !ticketId) {
        setTicketId(createdId);
        // The list of conversations is server-rendered; a new one belongs on it.
        router.refresh();
      }

      setMessages((current) => {
        const confirmed = current.map((message) =>
          message.id === optimistic.id ? { ...message, pending: false } : message,
        );
        const reply = typeof data.reply === "string" ? data.reply.trim() : "";
        return reply
          ? [...confirmed, localMessage("assistant", reply)]
          : [
              ...confirmed,
              localMessage(
                "system",
                data.status === "escalated"
                  ? "This is with a person now. They have everything the assistant checked."
                  : data.status === "closed" ? "Your message was saved, but this conversation has since been closed."
                  : "Saved. A person will reply in this thread.",
              ),
            ];
      });

      if (typeof data.status === "string") setStatus(data.status);
      if (data.status === "escalated") setEscalated(true);
    } catch (failure) {
      // A network failure can happen after the server saved the message. Keep
      // the draft, but do not claim the request definitely failed to save.
      setMessages((current) => current.filter((message) => message.id !== optimistic.id));
      setDraft(text);
      setError(failure instanceof TypeError ? "Connection interrupted. Your message may have been saved; check your conversations before sending it again." : failure instanceof Error ? failure.message : "Could not confirm your message. Check your conversations before sending it again.");
    } finally {
      setSending(false);
      setPresence("idle");
    }
  }, [draft, sending, ticketId, router]);

  const askForPerson = useCallback(async () => {
    if (!ticketId || escalating || escalated) return;
    setEscalating(true);
    setError(null);
    try {
      const response = await fetch(`/api/support/tickets/${ticketId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "escalate" }),
      });
      const data = (await response.json().catch(() => ({}))) as Reply;
      if (!response.ok || !data.ok) throw new Error(data.error ?? "That did not go through.");
      setEscalated(true);
      setStatus("escalated");
      setMessages((current) => [
        ...current,
        localMessage("system", "Passed to a person. Replies appear in this thread, and you will not be asked to explain it again."),
      ]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That did not go through.");
    } finally {
      setEscalating(false);
    }
  }, [ticketId, escalating, escalated]);

  const isClosed = closed || status === "closed";
  const showGreeting = messages.length === 0 && !isClosed;

  return (
    <div className="grid gap-3">
      {!compact && <AssistantPresence state={presence} textOnly={textOnly} />}

      <section
        className={`border border-line bg-[#fffdfa] ${compact ? "rounded-2xl p-3" : "rounded-[1.5rem] p-4 sm:p-5"}`}
        aria-label="Support conversation"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-[0.9375rem] font-semibold text-ink">
              {ticketId ? "Conversation" : "What is going wrong?"}
            </h2>
            {ticketId && (
              <button
                type="button"
                onClick={() => setSoundEnabled((prev) => !prev)}
                title={soundEnabled ? "Mute notification sounds" : "Enable notification sounds"}
                aria-label={soundEnabled ? "Mute notification sounds" : "Enable notification sounds"}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.8125rem] font-medium transition-colors ${
                  soundEnabled
                    ? "bg-lav-50 text-lav-800 ring-1 ring-lav-200 hover:bg-lav-100"
                    : "bg-zinc-100 text-zinc-500 ring-1 ring-zinc-200 hover:bg-zinc-200"
                }`}
              >
                <Bell className="h-3 w-3" />
                <span>{soundEnabled ? "Sound on" : "Muted"}</span>
              </button>
            )}
          </div>
          {status ? <SupportStatusPill status={status} /> : null}
        </div>

        {newReplyNotice ? (
          <div
            role="status"
            className="mt-2.5 flex items-center justify-between rounded-xl border border-lav-200 bg-lav-50 px-3 py-1.5 text-meta text-lav-900 animate-in fade-in"
          >
            <div className="flex items-center gap-1.5 font-medium">
              <Bell className="h-3.5 w-3.5 text-lav-700" />
              <span>{newReplyNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNewReplyNotice(null)}
              className="text-micro font-semibold text-lav-700 hover:text-lav-900"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        <div
          ref={logRef}
          className={`mt-3 grid gap-2.5 overflow-y-auto pr-1 ${compact ? "max-h-[min(10rem,25dvh)]" : "max-h-[26rem]"}`}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
        >
          {showGreeting ? (
            <div className={`${BUBBLE_BASE} mr-auto rounded-bl-md border border-lav-200 bg-lav-50/60`}>
              <div className="flex items-center gap-1.5">
                {!textOnly && <Sparkle className="h-3.5 w-3.5 text-lav-700" />}
                <span className="text-micro font-semibold text-lav-800">PryvaLogs assistant</span>
              </div>
              <p className="mt-1.5 text-[0.875rem] leading-relaxed text-ink-2">
                {compact
                  ? "Tell us what happened. The assistant will check your account records and connect you with live support whenever needed."
                  : "Tell us what happened and include the order or payment reference if you have it. The assistant will check your account records and provide instant resolution or connect you directly with the support team. Never share passwords, card details or verification codes."}
              </p>
            </div>
          ) : null}

          {messages.map((message) => (
            <Bubble key={message.id} message={message} textOnly={textOnly} />
          ))}

          {sending ? (
            <div className="mr-auto flex items-center gap-2 rounded-2xl rounded-bl-md border border-lav-200 bg-lav-50/40 px-4 py-2.5">
              {!textOnly && <Loader2 className="h-3.5 w-3.5 animate-spin text-lav-700" />}
              <span className="text-meta text-ink-2">Checking your account…</span>
            </div>
          ) : null}
        </div>

        {error ? (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-meta text-rose-800">
            {!textOnly && <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
            {error}
          </p>
        ) : null}

        {isClosed ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-cream/40 px-3 py-2 text-meta text-ink-3">
            This conversation is closed. <Link href="/dashboard/support" className="font-semibold text-lav-700 underline underline-offset-2">Start a new conversation</Link> if you need more help.
          </p>
        ) : (
          <form
            className="mt-3"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            {escalated ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/80 p-2.5 text-meta text-emerald-950">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="font-semibold text-micro">Need to chat with a real human agent right now?</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <a
                    href="https://wa.me/2348000000000?text=Hello%20Pryva%20Support%2C%20I%20need%20live%20human%20assistance"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-lg bg-[#25D366] px-2.5 py-1 text-micro font-bold text-white shadow-xs hover:opacity-90"
                  >
                    Chat on WhatsApp
                  </a>
                  <a
                    href="mailto:support@pryvalogs.com"
                    className="inline-flex items-center rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-micro font-bold text-emerald-900 hover:bg-emerald-50"
                  >
                    Email Us
                  </a>
                </div>
              </div>
            ) : null}

            <label htmlFor={messageId} className="sr-only">
              Your message
            </label>
            <textarea
              id={messageId}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                // Enter sends; Shift+Enter is a new line. A chat that needs a mouse
                // is the same complaint as a chat that answers once.
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              rows={compact ? 2 : 3}
              maxLength={8000}
              placeholder={
                messages.length === 0
                  ? "e.g. I paid ₦5,000 an hour ago and my wallet is still empty."
                  : "Add anything that would help — a reference, what you expected, what happened next."
              }
              className="field w-full resize-y"
              disabled={sending}
            />

            {examples.length > 0 && messages.length === 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {examples.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => setDraft(example)}
                    className="tap-row rounded-full border border-line bg-white px-2.5 py-1 text-micro text-ink-2 hover:border-lav-300 hover:text-lav-800"
                  >
                    {example}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={sending || draft.trim().length < 2}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-4 py-2 text-[0.8125rem] font-semibold text-white hover:bg-ink-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {!textOnly && (sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />)}
                {sending && textOnly ? "Sending…" : messages.length === 0 ? "Ask the assistant" : "Send"}
              </button>

              {ticketId && !escalated ? (
                <button
                  type="button"
                  onClick={() => void askForPerson()}
                  disabled={escalating || sending}
                  className="rounded-xl border border-line px-3 py-2 text-[0.8125rem] font-semibold text-ink-2 hover:border-lav-300 disabled:opacity-50"
                >
                  {escalating ? "Passing it on…" : "Ask for a person instead"}
                </button>
              ) : null}

              <span className="text-micro text-ink-3">Answers come from your own account records.</span>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
