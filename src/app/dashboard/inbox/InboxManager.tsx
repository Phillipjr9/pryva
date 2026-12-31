"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/dashboard/EmptyState";

type InboxView = {
  id: string;
  address: string;
  tier: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
  discardedAt: string | null;
};

type MessageView = {
  subject: string | null;
  from: string | null;
  body: string | null;
  code: string | null;
  receivedAt: string | null;
};

export type PaidEmailProduct = {
  id: string;
  name: string;
  domain: string | null;
  costNgn: number | null;
  priceNgn: number | null;
  stock: number | null;
};

/**
 * How often an open inbox checks itself for mail.
 */
const POLL_INTERVAL_MS = 15_000;

export function InboxManager({
  manageOnly = false,
  initialProductId = null,
}: {
  manageOnly?: boolean;
  initialProductId?: string | null;
} = {}) {
  const [inboxes, setInboxes] = useState<InboxView[]>([]);
  const [emailProducts, setEmailProducts] = useState<PaidEmailProduct[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialProductId);
  const [showBuyModal, setShowBuyModal] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [disabledReason, setDisabledReason] = useState<"preview" | "not_configured" | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [buyingPaid, setBuyingPaid] = useState(false);
  const [checking, setChecking] = useState(false);
  const [discardingId, setDiscardingId] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  // Track which inbox owns a poll. Switching inboxes may start a new poll even
  // while the previous one is still in flight; stale results must not be shown
  // under a different address.
  const inFlight = useRef<{ inboxId: string } | null>(null);

  const active = inboxes.find((inbox) => inbox.status === "active") ?? null;
  const activeId = active?.id ?? null;
  const savedInboxes = inboxes.filter((inbox) => inbox.status !== "discarded");

  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => {
    setLoadState("loading");
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/inbox", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data?.error ?? "Could not load your inboxes.");
        if (controller.signal.aborted) return;
        setInboxes(Array.isArray(data.inboxes) ? data.inboxes : []);
        setConfigured(data.configured !== false);
        setDisabledReason(
          data.reason === "preview" || data.reason === "not_configured" ? data.reason : null,
        );
        setLoadState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadState("error");
      });

    fetch("/api/inbox/products", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (res.ok && data.ok && Array.isArray(data.products)) {
          setEmailProducts(data.products);
          setSelectedProductId((prev) =>
            initialProductId && data.products.some((p: PaidEmailProduct) => p.id === initialProductId)
              ? initialProductId
              : (prev || data.products[0]?.id || null),
          );
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [reloadKey, initialProductId]);

  const checkForMail = useCallback(
    async (inboxId: string, silent = false) => {
      if (inFlight.current?.inboxId === inboxId) return;
      const request = { inboxId };
      inFlight.current = request;
      setChecking(!silent);
      try {
        const response = await fetch("/api/inbox/poll", {
          method: "POST",
          headers: { "content-type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ inboxId }),
        });
        const data = await response.json();
        if (inFlight.current !== request) return;
        if (!response.ok || !data.ok) {
          setError(data?.error ?? "Could not read that inbox.");
          return;
        }
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setCode(typeof data.code === "string" ? data.code : null);
        setLastChecked(new Date());
        setError(typeof data.warning === "string" ? data.warning : null);
      } catch {
        if (inFlight.current === request) setError("Could not reach the inbox. Try again.");
      } finally {
        if (inFlight.current === request) {
          inFlight.current = null;
          setChecking(false);
        }
      }
    },
    [],
  );

  // Check as soon as an inbox becomes active, then on interval
  useEffect(() => {
    if (!activeId) return;
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void checkForMail(activeId, true);
    };
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, POLL_INTERVAL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      if (inFlight.current?.inboxId === activeId) inFlight.current = null;
    };
  }, [activeId, checkForMail]);

  async function handleCreate() {
    setCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/inbox", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: "{}",
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        setError(data?.error ?? "Could not create an inbox.");
        return;
      }
      setMessages([]);
      setCode(null);
      setLastChecked(null);

      const newInbox = data.inbox as InboxView;
      setInboxes((current) => [
        newInbox,
        ...current.map((ib) => (ib.status === "active" ? { ...ib, status: "saved" } : ib)),
      ]);
      void checkForMail(newInbox.id);
    } catch {
      setError("Could not create an inbox. Try again.");
    } finally {
      setCreating(false);
    }
  }

  async function handleBuyPaidEmail(productId?: string) {
    setBuyingPaid(true);
    setError(null);
    try {
      const response = await fetch("/api/inbox/purchase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ productId: productId ?? selectedProductId }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        setError(data?.error ?? "Could not purchase email OTP.");
        return;
      }
      setMessages([]);
      setCode(null);
      setLastChecked(null);
      setShowBuyModal(false);

      const newInbox = data.inbox as InboxView;
      setInboxes((current) => [
        newInbox,
        ...current.map((ib) => (ib.status === "active" ? { ...ib, status: "saved" } : ib)),
      ]);
      void checkForMail(newInbox.id);
    } catch {
      setError("Could not purchase email OTP. Try again.");
    } finally {
      setBuyingPaid(false);
    }
  }

  async function handleSelect(inboxId: string) {
    setSelectingId(inboxId);
    setError(null);
    try {
      const response = await fetch("/api/inbox/select", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ inboxId }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        setError(data?.error ?? "Could not switch to that inbox.");
        return;
      }
      const activated = data.inbox as InboxView;
      setInboxes((current) =>
        current.map((ib) =>
          ib.id === inboxId
            ? activated
            : ib.status === "active"
              ? { ...ib, status: "saved" }
              : ib,
        ),
      );
      setMessages([]);
      setCode(null);
      setLastChecked(null);
      void checkForMail(inboxId);
    } catch {
      setError("Could not switch inboxes. Try again.");
    } finally {
      setSelectingId(null);
    }
  }

  async function handleDiscard(inboxId: string) {
    setDiscardingId(inboxId);
    setError(null);
    try {
      const response = await fetch("/api/inbox/discard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ inboxId }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        setError(data?.error ?? "Could not discard that inbox.");
        return;
      }
      setInboxes((current) =>
        current.map((ib) => (ib.id === inboxId ? (data.inbox as InboxView) : ib)),
      );

      // If we discarded the active one, invalidate its poll immediately, then
      // switch to a saved inbox. A late response must not restore its messages.
      if (active?.id === inboxId) {
        if (inFlight.current?.inboxId === inboxId) inFlight.current = null;
        setChecking(false);
        const nextSaved = inboxes.find((ib) => ib.id !== inboxId && ib.status !== "discarded");
        if (nextSaved) {
          void handleSelect(nextSaved.id);
        } else {
          setMessages([]);
          setCode(null);
          setLastChecked(null);
        }
      }
    } catch {
      setError("Could not discard that inbox. Try again.");
    } finally {
      setDiscardingId(null);
    }
  }

  async function copyAddress(address: string, id: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError("Could not copy. Select the address and copy it manually.");
    }
  }

  if (loadState === "loading") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-white py-16 text-ink-3 shadow-xs">
        <span className="inline-block size-6 animate-spin rounded-full border-2 border-lav-200 border-t-lav-700" aria-hidden="true" />
        <span role="status" className="text-[0.875rem] font-medium text-ink-2">Loading your inbox…</span>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="space-y-3">
        <EmptyState
          title="Could not load your inbox"
          body="Something went wrong reading your inboxes. Try again, and contact support if it keeps happening."
        />
        <div className="flex justify-center">
          <button
            type="button"
            onClick={reload}
            className="btn border border-line bg-white !px-4 !py-2.5 !text-[0.8125rem] sm:!text-[0.8125rem] text-ink hover:border-lav-200"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!configured && inboxes.length === 0) {
    return (
      <EmptyState
        title={
          disabledReason === "preview"
            ? "Temporary inboxes are not available in this preview"
            : "Temporary inboxes are not available yet"
        }
        body={
          disabledReason === "preview"
            ? "Inboxes cannot be created in this preview."
            : "You cannot create an inbox right now. Please check back later or contact support."
        }
      />
    );
  }

  const selectedProduct = emailProducts.find((p) => p.id === selectedProductId) ?? emailProducts[0] ?? null;

  return (
    <div className="space-y-5">
      <p className="text-[0.8125rem] text-ink-3">
        Temporary mailboxes use third-party providers and may not be private. Avoid sensitive information. Saved messages may remain in your account after discard.
      </p>
      {!configured && (
        <p className="text-[0.8125rem] text-amber-700">
          New inbox creation is temporarily unavailable. You can still access existing inboxes.
        </p>
      )}

      {/* When no active inbox, show choice between Free and Paid Email OTP */}
      {!active && !manageOnly && (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Free Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-white p-5">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-micro font-semibold uppercase tracking-wider text-emerald-800">
                  Free
                </span>
                <span className="text-meta text-ink-3">Daily allowance</span>
              </div>
              <h2 className="mt-2.5 text-[1.125rem] font-semibold text-ink">Free Temporary Inbox</h2>
              <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">
                Generate a free disposable address for 1 quick verification code. Live for the session and checked every 15 seconds.
              </p>
            </div>
            <div className="mt-5">
              <button
                type="button"
                onClick={() => void handleCreate()}
                disabled={creating || !configured}
                className="btn btn-primary w-full !py-2.5 !text-[0.8125rem] disabled:opacity-50"
              >
                {creating ? "Creating free inbox…" : "Create free inbox"}
              </button>
            </div>
          </div>

          {/* Paid Email OTP Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-lav-300 bg-white p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-lav-100 px-2.5 py-0.5 text-micro font-semibold uppercase tracking-wider text-lav-800">
                  Paid Email OTP
                </span>
                {selectedProduct?.priceNgn ? (
                  <span className="text-[0.9375rem] font-bold text-ink">
                    ₦{selectedProduct.priceNgn.toLocaleString()}
                  </span>
                ) : null}
              </div>
              <h2 className="mt-2.5 text-[1.125rem] font-semibold text-ink">Dedicated Email OTP Inbox</h2>
              <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">
                Dedicated domain address for higher delivery rates across specific apps and services. 24-hour activation lifetime.
              </p>

              {emailProducts.length > 0 && (
                <div className="mt-3">
                  <label htmlFor="email-product-select" className="block text-meta font-medium text-ink-2 mb-1">
                    Select email domain / service
                  </label>
                  <select
                    id="email-product-select"
                    value={selectedProductId ?? ""}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="w-full rounded-xl border border-line bg-cream/40 px-3 py-2 text-[0.8125rem] text-ink focus:border-lav-400 focus:outline-none"
                  >
                    {emailProducts.map((prod) => (
                      <option key={prod.id} value={prod.id}>
                        {prod.name} {prod.domain ? `(${prod.domain})` : ""} {prod.priceNgn ? `— ₦${prod.priceNgn.toLocaleString()}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="mt-5">
              <button
                type="button"
                onClick={() => void handleBuyPaidEmail()}
                disabled={buyingPaid || !configured || emailProducts.length === 0}
                className="btn btn-primary w-full !py-2.5 !text-[0.8125rem] disabled:opacity-50"
              >
                {buyingPaid
                  ? "Purchasing…"
                  : selectedProduct?.priceNgn
                    ? `Buy Email OTP (₦${selectedProduct.priceNgn.toLocaleString()})`
                    : "Buy Email OTP"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Mailbox Card */}
      {active && (
        <div className="rounded-2xl border border-line bg-white p-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 max-w-full">
                <div className="flex items-center gap-2">
                  <p className="text-meta uppercase tracking-wide text-ink-3">Active inbox</p>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-micro font-medium text-emerald-700">
                    Live
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-micro font-medium ${
                      active.tier === "paid" ? "bg-lav-100 text-lav-800" : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {active.tier === "paid" ? "Paid OTP" : "Free"}
                  </span>
                </div>
                <p className="mt-1 [overflow-wrap:anywhere] font-mono text-[1rem] font-medium text-ink sm:text-[1.125rem]">
                  {active.address}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyAddress(active.address, active.id)}
                  className="btn border border-line bg-white !px-3.5 !py-2 !text-[0.8125rem] sm:!text-[0.8125rem] text-ink hover:border-lav-200"
                >
                  {copiedId === active.id ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() => void checkForMail(active.id)}
                  disabled={checking}
                  className="btn border border-line bg-white !px-3.5 !py-2 !text-[0.8125rem] sm:!text-[0.8125rem] text-ink hover:border-lav-200 disabled:opacity-50"
                >
                  {checking ? "Checking…" : "Check mail"}
                </button>
                {!manageOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCreate()}
                      disabled={creating || !configured}
                      className="btn border border-line bg-white !px-3.5 !py-2 !text-[0.8125rem] sm:!text-[0.8125rem] text-ink hover:border-lav-200 disabled:opacity-50"
                    >
                      {creating ? "Creating…" : "New free email"}
                    </button>
                    {emailProducts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowBuyModal(true)}
                        className="btn btn-primary !px-3.5 !py-2 !text-[0.8125rem] sm:!text-[0.8125rem]"
                      >
                        Buy paid OTP
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-ink-3">
              <span className="flex items-center gap-1.5">
                {lastChecked
                  ? `Checked at ${lastChecked.toLocaleTimeString()}`
                  : "Auto-refreshing every 15 seconds"}
              </span>
              {active.expiresAt && (
                <span>Expires {new Date(active.expiresAt).toLocaleString()}</span>
              )}
            </div>

            {/* OTP Banner */}
            {code && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                <p className="text-meta uppercase tracking-wide text-emerald-700">
                  Verification code
                </p>
                <p className="mt-1 [overflow-wrap:anywhere] font-mono text-[1.5rem] font-semibold tracking-widest text-emerald-900">
                  {code}
                </p>
              </div>
            )}

            {/* Messages List */}
            {messages.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[0.8125rem] text-ink-3">
                Nothing has arrived yet. Send an email to the address above and it will appear here
                automatically.
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-meta font-medium uppercase tracking-wide text-ink-3">
                  Received messages ({messages.length})
                </p>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {messages.map((message, index) => {
                    const key = `${message.receivedAt ?? ""}-${message.subject ?? ""}-${index}`;
                    const isOpen = opened === key;
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          onClick={() => setOpened(isOpen ? null : key)}
                          className="flex w-full items-center justify-between p-3.5 text-left hover:bg-lav-50/20"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[0.875rem] font-medium text-ink">
                              {message.subject || "(No subject)"}
                            </p>
                            <p className="mt-0.5 truncate text-meta text-ink-3">
                              From: {message.from || "Unknown sender"}
                            </p>
                          </div>
                          {message.receivedAt && (
                            <span className="ml-3 shrink-0 text-meta text-ink-3">
                              {new Date(message.receivedAt).toLocaleTimeString()}
                            </span>
                          )}
                        </button>

                        {isOpen && message.body && (
                          <div className="border-t border-line bg-cream/30 p-4">
                            <EmailContentViewer body={message.body} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => void handleDiscard(active.id)}
                disabled={discardingId === active.id}
                className="btn border border-rose-200 bg-white !px-3 !py-1.5 !text-[0.8125rem] text-rose-700 hover:bg-rose-50 disabled:opacity-50"
              >
                Discard this email
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Buy Paid OTP Modal / Dialog */}
      {showBuyModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl">
            <h3 className="text-[1.125rem] font-semibold text-ink">Buy Dedicated Email OTP</h3>
            <p className="mt-1 text-[0.8125rem] text-ink-2">
              Get a dedicated verification address for 24 hours. Your current inbox will be saved.
            </p>

            <div className="mt-4">
              <label htmlFor="modal-product-select" className="block text-meta font-medium text-ink-2 mb-1.5">
                Service / Domain
              </label>
              <select
                id="modal-product-select"
                value={selectedProductId ?? ""}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full rounded-xl border border-line bg-cream/40 px-3 py-2 text-[0.875rem] text-ink focus:border-lav-400 focus:outline-none"
              >
                {emailProducts.map((prod) => (
                  <option key={prod.id} value={prod.id}>
                    {prod.name} {prod.domain ? `(${prod.domain})` : ""} {prod.priceNgn ? `— ₦${prod.priceNgn.toLocaleString()}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBuyModal(false)}
                className="btn border border-line bg-white !px-4 !py-2 !text-[0.8125rem] text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleBuyPaidEmail()}
                disabled={buyingPaid}
                className="btn btn-primary !px-4 !py-2 !text-[0.8125rem]"
              >
                {buyingPaid
                  ? "Purchasing…"
                  : selectedProduct?.priceNgn
                    ? `Purchase (₦${selectedProduct.priceNgn.toLocaleString()})`
                    : "Purchase"}
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[0.8125rem] leading-relaxed text-rose-700"
        >
          {error}
        </p>
      )}

      {/* Saved / Previous Inboxes List */}
      {savedInboxes.length > 0 && (
        <div className="rounded-2xl border border-line bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[0.9375rem] font-medium text-ink">Saved inboxes</h2>
              <p className="mt-0.5 text-meta text-ink-3">
                Your email addresses are saved here. Click &ldquo;Use this inbox&rdquo; to switch back
                to any saved email.
              </p>
            </div>
          </div>

          <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
            {savedInboxes.map((inbox) => {
              const isActive = inbox.id === active?.id;
              const isSelecting = selectingId === inbox.id;
              const isDiscarding = discardingId === inbox.id;

              return (
                <li
                  key={inbox.id}
                  className={`grid min-w-0 grid-cols-1 items-center gap-3 p-3.5 xl:grid-cols-[minmax(0,1fr)_auto] ${
                    isActive ? "bg-lav-50/20" : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 [overflow-wrap:anywhere] font-mono text-[0.875rem] font-medium text-ink">
                        {inbox.address}
                      </span>
                      {isActive && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-micro font-semibold uppercase tracking-wider text-emerald-800">
                          Active
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-micro font-medium ${
                          inbox.tier === "paid" ? "bg-lav-100 text-lav-800" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {inbox.tier === "paid" ? "Paid OTP" : "Free"}
                      </span>
                    </div>
                    <span className="mt-0.5 block text-meta text-ink-3">
                      Created {new Date(inbox.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Actions for ${inbox.address}`}>
                    <button
                      type="button"
                      onClick={() => void copyAddress(inbox.address, inbox.id)}
                      className="btn min-h-11 min-w-11 shrink-0 border border-line bg-white !p-2 text-ink hover:border-lav-200"
                      title="Copy address"
                    >
                      {copiedId === inbox.id ? "Copied" : "Copy address"}
                    </button>

                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => void handleSelect(inbox.id)}
                        disabled={isSelecting}
                        className="btn min-h-11 border border-line bg-white !px-3 !py-1.5 !text-[0.8125rem] text-ink hover:border-lav-200 disabled:opacity-50"
                      >
                        Use this inbox
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDiscard(inbox.id)}
                      disabled={isDiscarding}
                      className="btn min-h-11 min-w-11 shrink-0 border border-line bg-white !p-2 text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50"
                      title="Delete inbox"
                    >
                      {isDiscarding ? "Deleting…" : "Delete inbox"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function EmailContentViewer({ body }: { body: string }) {
  const [viewMode, setViewMode] = useState<"html" | "text">("html");
  const [iframeHeight, setIframeHeight] = useState(380);
  const [copied, setCopied] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const isHtml = /<\/?[a-z][\s\S]*>/i.test(body);

  const preparedHtml = isHtml
    ? (() => {
        const sanitized = body
          .replace(/<base\s+[^>]*>/gi, "")
          .replace(/<head\s*>/i, '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">')
          .replace(/<body\s*/i, '<body style="margin:0;padding:0;background:#ffffff;" ');

        const normalized = sanitized.includes("<html")
          ? sanitized
          : `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"></head><body style="margin:0;padding:0;background:#ffffff;">${sanitized}</body></html>`;

        return normalized.replace(
          /<head>/i,
          '<head><style>body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.5; color: #1e1e24; word-break: break-word; } img { max-width: 100% !important; height: auto !important; } a { color: #5c4eb4; text-decoration: underline; } table { max-width: 100% !important; }</style>',
        );
      })()
    : null;

  const plainText = body
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s{2,}/g, " ")
    .trim();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText || body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback or ignore
    }
  };

  const handleIframeLoad = () => {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (doc?.body) {
        const height = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight, 200);
        setIframeHeight(Math.min(height + 30, 800));
      }
    } catch {
      // Sandboxed iframe cross-origin protection
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex items-center gap-1.5 rounded-lg border border-line bg-white p-0.5 text-[0.8125rem]">
          {isHtml && (
            <button
              type="button"
              onClick={() => setViewMode("html")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                viewMode === "html" ? "bg-lav-700 text-white" : "text-ink-2 hover:text-ink"
              }`}
            >
              Formatted (HTML)
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode("text")}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
              viewMode === "text" || !isHtml ? "bg-lav-700 text-white" : "text-ink-2 hover:text-ink"
            }`}
          >
            Plain text
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="btn border border-line bg-white !px-2.5 !py-1 !text-micro text-ink hover:border-lav-200"
        >
          {copied ? "Copied" : "Copy body"}
        </button>
      </div>

      {viewMode === "html" && preparedHtml ? (
        <div className="overflow-hidden rounded-xl border border-line bg-white">
          <iframe
            ref={iframeRef}
            srcDoc={preparedHtml}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            title="Email message body"
            onLoad={handleIframeLoad}
            style={{ height: `${iframeHeight}px`, width: "100%", border: "none", display: "block" }}
          />
        </div>
      ) : (
        <pre className="max-h-[500px] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-white p-4 font-mono text-[0.8125rem] leading-relaxed text-ink">
          {plainText || body}
        </pre>
      )}
    </div>
  );
}
