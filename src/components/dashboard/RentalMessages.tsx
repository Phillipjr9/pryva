"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { DeliveryCopy } from "./DeliveryCopy";
import { Refresh, Clock, MessageCircle } from "@/components/icons";

export type RentalMessage = {
  time: number;
  sender: string | null;
  text: string;
};

/** Extract a likely numeric verification/OTP code from an SMS message body. */
function extractOtpCode(text: string): string | null {
  // Matches e.g. "code is 123456", "G-123456", "OTP: 987654", or standalone 4-8 digit codes
  const codeMatch = text.match(/(?:code|otp|pin|passcode|is|is:)\s*[:#-]?\s*([0-9]{4,8})\b/i) ||
    text.match(/\b([0-9]{4,8})\b/);
  return codeMatch ? codeMatch[1] : null;
}

export function RentalMessages({ orderId, expires }: { orderId: string; expires: number }) {
  const [messages, setMessages] = useState<RentalMessage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [isExpired, setIsExpired] = useState(() => Date.now() >= expires);
  const isMounted = useRef(false);

  const fetchMessages = useCallback(async (isInitial = false) => {
    if (Date.now() >= expires) {
      setIsExpired(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${orderId}/messages`, {
        method: "POST",
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 429) {
        if (!isInitial) setError("Please wait a moment before checking again.");
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (isMounted.current && Array.isArray(data.messages)) {
        setMessages(data.messages);
        setLastChecked(new Date());
      }
    } catch {
      if (!isInitial && isMounted.current) {
        setError("Unable to refresh messages right now. The number is active—try checking again in a moment.");
      }
    } finally {
      if (isMounted.current) setBusy(false);
    }
  }, [orderId, expires]);

  useEffect(() => {
    isMounted.current = true;
    const timer = setTimeout(() => {
      if (Date.now() >= expires) {
        setIsExpired(true);
        return;
      }
      if (isMounted.current) void fetchMessages(true);
    }, 0);

    return () => {
      isMounted.current = false;
      clearTimeout(timer);
    };
  }, [fetchMessages, expires]);

  return (
    <section aria-labelledby="rental-messages-heading" className="rounded-2xl border border-line bg-[#fffdfa] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="rental-messages-heading" className="text-[0.9375rem] font-bold text-ink sm:text-base">
              Rental SMS Inbox
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-micro font-semibold text-emerald-700">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
              Active
            </span>
          </div>
          <p className="mt-0.5 text-meta text-ink-3">
            Incoming messages received on this number anytime during your rental
          </p>
        </div>

        <button
          type="button"
          disabled={busy || isExpired}
          onClick={() => void fetchMessages()}
          className="tap inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-lav-200 bg-white px-3 text-xs font-bold text-lav-700 shadow-xs transition-all hover:bg-lav-50 hover:text-lav-800 disabled:opacity-60"
        >
          <Refresh width={14} height={14} className={busy ? "animate-spin" : ""} aria-hidden="true" />
          <span>{busy ? "Checking…" : "Check new messages"}</span>
        </button>
      </div>

      {lastChecked && (
        <p className="mt-2 text-micro text-ink-3">
          Last checked at {lastChecked.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </p>
      )}

      {error && (
        <div role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-meta text-amber-800">
          {error}
        </div>
      )}

      {/* Messages list or empty state */}
      <div className="mt-3.5 divide-y divide-line/70">
        {messages === null && busy ? (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center text-meta text-ink-3">
            <span className="inline-block size-5 animate-spin rounded-full border-2 border-lav-200 border-t-lav-700" aria-hidden="true" />
            <p>Loading messages received on this number…</p>
          </div>
        ) : messages && messages.length > 0 ? (
          messages.map((message, idx) => {
            const detectedCode = extractOtpCode(message.text);
            return (
              <article key={idx} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-6 items-center justify-center rounded-lg bg-lav-100 text-lav-800 font-bold text-[11px]">
                      {message.sender ? message.sender.charAt(0).toUpperCase() : "S"}
                    </span>
                    <strong className="text-sm font-semibold text-ink">
                      {message.sender || "Unknown Sender"}
                    </strong>
                  </div>
                  <span className="flex items-center gap-1 text-micro text-ink-3">
                    <Clock width={12} height={12} aria-hidden="true" />
                    {new Date(message.time).toLocaleString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>

                <p className="mt-1.5 whitespace-pre-wrap break-words rounded-xl bg-cream/40 p-3 text-sm text-ink-2 select-all font-sans">
                  {message.text}
                </p>

                {detectedCode && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-lav-200/80 bg-lav-50/60 px-3 py-1.5">
                    <span className="text-micro font-medium text-lav-800">
                      Detected Code: <strong className="font-mono text-xs">{detectedCode}</strong>
                    </span>
                    <DeliveryCopy value={detectedCode} label="Copy code" />
                  </div>
                )}
              </article>
            );
          })
        ) : (
          <div className="rounded-xl border border-dashed border-lav-200 bg-cream/30 px-4 py-8 text-center text-meta text-ink-3">
            <div className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-lav-100/70 text-lav-700">
              <MessageCircle width={20} height={20} aria-hidden="true" />
            </div>
            <p className="font-semibold text-ink">No messages received yet</p>
            <p className="mt-1 text-micro leading-relaxed">
              This number is active and ready to receive SMS anytime. Send your verification request or SMS to this number, then click <strong>Check new messages</strong>.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
