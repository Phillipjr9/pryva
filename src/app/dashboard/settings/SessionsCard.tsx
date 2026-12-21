"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/ui/Toast";


type Session = {
  id: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
};

function when(value: string) {
  return new Date(value).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Device/session management. The API already existed but the screen showed
 * "Coming Soon", so nobody could see — or revoke — a stolen session.
 */
export function SessionsCard() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch("/api/user/sessions", { cache: "no-store" });
      const data = (await response.json()) as { sessions?: Session[]; error?: string };
      if (response.ok && Array.isArray(data.sessions)) setSessions(data.sessions);
      else setLoadError(data.error ?? "Could not load your sessions.");
    } catch {
      setLoadError("Could not load your sessions. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function revoke(sessionId?: string, all = false) {
    setBusy(sessionId ?? "all");
    try {
      const response = await fetch("/api/user/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(all ? { revokeAll: true } : { sessionId }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        toast.error(data.error ?? "Could not revoke that session.");
        return;
      }
      toast.success(all ? "Signed out everywhere else." : "Session signed out.");
      await load();
    } catch {
      toast.error("Could not revoke that session.");
    } finally {
      setBusy(null);
    }
  }

  const others = sessions.filter((session) => !session.isCurrent).length;

  return (
    <section className="rounded-[1.5rem] border border-line bg-[#fffdfa] p-5 sm:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">

          <div>
            <h2 className="text-[0.9375rem] font-semibold">Active sessions</h2>
            <p className="mt-0.5 text-[0.8125rem] text-ink-2">
              Showing up to 200 recent active sessions for this account.
            </p>
          </div>
        </div>
        {others > 0 && (
          <button
            type="button"
            onClick={() => void revoke(undefined, true)}
            disabled={busy !== null || loading}
            className="btn border border-line bg-white !px-3 !py-1.5 !text-[0.8125rem] sm:!text-[0.8125rem] text-ink hover:border-lav-200 disabled:opacity-50"
          >
            {busy === "all" ? (
              <>
                 Signing out…
              </>
            ) : (
              "Sign out other devices"
            )}
          </button>
        )}
      </div>

      <div className="mt-4 space-y-2">
        {loading && <p className="text-[0.8125rem] text-ink-3">Loading…</p>}

        {loadError && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-meta text-amber-900">
          <p>{loadError}{sessions.length > 0 ? " The list below may be out of date." : ""}</p>
          <button type="button" onClick={() => void load()} disabled={loading} className="mt-2 min-h-11 rounded-lg border border-amber-300 bg-white px-3 font-semibold disabled:opacity-50">Try again</button>
        </div>}

        {!loading && !loadError && sessions.length === 0 && (
          <p className="text-[0.8125rem] text-ink-3">No active sessions found.</p>
        )}

        {sessions.map((session) => (
          <div
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-cream/50 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-[0.8125rem] font-medium text-ink">
                {session.isCurrent ? "This device" : "Another device"}
                {session.isCurrent && (
                  <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-micro font-semibold text-emerald-700">
                    Active now
                  </span>
                )}
              </p>
              <p className="text-meta text-ink-3">
                Signed in {when(session.createdAt)} · expires {when(session.expiresAt)}
              </p>
            </div>
            {!session.isCurrent && (
              <button
                type="button"
                onClick={() => void revoke(session.id)}
                disabled={busy !== null || loading}
                className="min-h-11 rounded-full px-2.5 py-1 text-meta font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
              >
                {busy === session.id ? "Signing out…" : "Sign out"}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
