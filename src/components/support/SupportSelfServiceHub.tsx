"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatNaira } from "@/lib/services/catalog";
import { ArrowRight, Check, Clock, Loader2, Refresh, Shield, Wallet, Zap } from "@/components/icons";

type ActiveOrder = {
  id: string;
  reference: string;
  productName: string;
  planLabel: string;
  amount: number;
  status: string;
  otpCode: string | null;
  expiresAt: string | null;
  createdAt: string;
};

export function SupportSelfServiceHub() {
  const router = useRouter();
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null);
  const [activeOrdersList, setActiveOrdersList] = useState<ActiveOrder[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function executeAction(actionKey: string) {
    setLoadingAction(actionKey);
    setFeedback(null);
    if (actionKey !== "get_active_orders") {
      setActiveOrdersList(null);
    }

    try {
      const response = await fetch("/api/support/self-service", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionKey }),
      });

      const data = await response.json();

      if (!response.ok || data.error) {
        setFeedback({
          type: "error",
          message: data.error ?? "Something went wrong. Please try again or message support.",
        });
        return;
      }

      if (actionKey === "get_active_orders") {
        setActiveOrdersList(data.orders ?? []);
        if ((data.orders ?? []).length === 0) {
          setFeedback({
            type: "info",
            message: "You have no active orders or pending deliveries.",
          });
        }
      } else {
        const isSuccess = (data.creditedCount ?? 0) > 0 || (data.refundedCount ?? 0) > 0;
        setFeedback({
          type: isSuccess ? "success" : "info",
          message: data.message ?? "Action completed successfully.",
        });
        if (isSuccess) {
          router.refresh();
        }
      }
    } catch {
      setFeedback({
        type: "error",
        message: "Network request failed. Please check your connection.",
      });
    } finally {
      setLoadingAction(null);
    }
  }

  function copyCode(id: string, code: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  }

  return (
    <section aria-labelledby="self-service-title" className="glass-panel rounded-[1.75rem] p-5 shadow-[0_8px_32px_-8px_rgba(79,59,131,0.08)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center rounded-lg bg-lav-100 p-1.5 text-lav-800 shadow-xs">
              <Zap className="h-4 w-4" />
            </span>
            <h2 id="self-service-title" className="text-[1.0625rem] font-bold text-ink sm:text-[1.125rem]">
              Instant Self-Service Tools
            </h2>
          </div>
          <p className="mt-1 text-meta text-ink-2">
            Resolve common payment, refund, and delivery issues with 1-click automated tools.
          </p>
        </div>
        <span className="glass-pill rounded-full px-3 py-1 text-micro font-bold text-emerald-800">
          ● Instant Automated Actions
        </span>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mt-4 flex items-start gap-2.5 rounded-2xl border p-4 text-meta leading-relaxed transition-all ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50/90 text-emerald-900 shadow-xs"
              : feedback.type === "error"
                ? "border-rose-200 bg-rose-50/90 text-rose-900 shadow-xs"
                : "border-lav-200 bg-lav-50/90 text-lav-900 shadow-xs"
          }`}
        >
          {feedback.type === "success" ? (
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <Shield className="mt-0.5 h-4 w-4 shrink-0 text-lav-600" />
          )}
          <span className="font-medium">{feedback.message}</span>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Missing Deposit Reconciler */}
        <div className="glass-card-elevated flex flex-col justify-between rounded-2xl p-4">
          <div>
            <div className="flex items-center gap-2 text-lav-700">
              <Wallet className="h-4 w-4" />
              <h3 className="text-sm font-bold text-ink">Check Missing Deposit</h3>
            </div>
            <p className="mt-1.5 text-micro leading-relaxed text-ink-3">
              Paid but wallet wasn&apos;t credited? Verifies recent transactions with the payment gateway.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() => executeAction("reconcile_deposits")}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-lav-50/90 py-2.5 text-center text-micro font-bold text-lav-800 transition-colors hover:bg-lav-100 disabled:opacity-50 shadow-xs"
          >
            {loadingAction === "reconcile_deposits" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Checking payment...</span>
              </>
            ) : (
              <>
                <Refresh className="h-3.5 w-3.5" />
                <span>Verify & Credit Wallet</span>
              </>
            )}
          </button>
        </div>

        {/* 2. Undelivered OTP Auto-Refund */}
        <div className="glass-card-elevated flex flex-col justify-between rounded-2xl p-4">
          <div>
            <div className="flex items-center gap-2 text-lav-700">
              <Shield className="h-4 w-4" />
              <h3 className="text-sm font-bold text-ink">Claim Number Refund</h3>
            </div>
            <p className="mt-1.5 text-micro leading-relaxed text-ink-3">
              Didn&apos;t receive your SMS code? Scans for timed-out orders and refunds Naira to your wallet.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() => executeAction("process_refunds")}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-lav-50/90 py-2.5 text-center text-micro font-bold text-lav-800 transition-colors hover:bg-lav-100 disabled:opacity-50 shadow-xs"
          >
            {loadingAction === "process_refunds" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Scanning orders...</span>
              </>
            ) : (
              <>
                <Refresh className="h-3.5 w-3.5" />
                <span>Scan & Claim Refund</span>
              </>
            )}
          </button>
        </div>

        {/* 3. Live Order & Code Extractor */}
        <div className="glass-card-elevated flex flex-col justify-between rounded-2xl p-4">
          <div>
            <div className="flex items-center gap-2 text-lav-700">
              <Clock className="h-4 w-4" />
              <h3 className="text-sm font-bold text-ink">Check Live Codes</h3>
            </div>
            <p className="mt-1.5 text-micro leading-relaxed text-ink-3">
              View latest received SMS OTP codes, countdown timers, and installation credentials.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() => executeAction("get_active_orders")}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-lav-50/90 py-2.5 text-center text-micro font-bold text-lav-800 transition-colors hover:bg-lav-100 disabled:opacity-50 shadow-xs"
          >
            {loadingAction === "get_active_orders" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading codes...</span>
              </>
            ) : (
              <>
                <span>View Recent Codes</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        {/* 4. Resend Verification Email */}
        <div className="glass-card-elevated flex flex-col justify-between rounded-2xl p-4">
          <div>
            <div className="flex items-center gap-2 text-lav-700">
              <Zap className="h-4 w-4" />
              <h3 className="text-sm font-bold text-ink">Resend Email Link</h3>
            </div>
            <p className="mt-1.5 text-micro leading-relaxed text-ink-3">
              Didn&apos;t get your account verification link? Dispatches a fresh link to your registered email.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() => executeAction("resend_verification")}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-lav-50/90 py-2.5 text-center text-micro font-bold text-lav-800 transition-colors hover:bg-lav-100 disabled:opacity-50 shadow-xs"
          >
            {loadingAction === "resend_verification" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Sending email...</span>
              </>
            ) : (
              <>
                <span>Send Fresh Link</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Render Active Orders & Live Codes table if loaded */}
      {activeOrdersList && activeOrdersList.length > 0 && (
        <div className="mt-5 rounded-2xl border border-lav-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-line">
            <h3 className="text-sm font-bold text-ink">Recent Orders &amp; Live OTPs</h3>
            <span className="text-micro text-ink-3">{activeOrdersList.length} recent orders found</span>
          </div>
          <div className="mt-3 divide-y divide-line/70">
            {activeOrdersList.map((order) => (
              <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">
                    {order.productName} · {order.planLabel}
                  </p>
                  <p className="text-micro text-ink-3">
                    Ref: {order.reference} · {formatNaira(order.amount)} · Status: <span className="font-semibold uppercase text-ink-2">{order.status}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {order.otpCode ? (
                    <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-1.5 border border-emerald-200">
                      <span className="font-mono text-sm font-bold text-emerald-900 tracking-wider">
                        {order.otpCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyCode(order.id, order.otpCode!)}
                        className="rounded-lg bg-white px-2 py-0.5 text-micro font-bold text-emerald-800 shadow-xs hover:bg-emerald-100"
                      >
                        {copiedId === order.id ? "Copied!" : "Copy"}
                      </button>
                    </div>
                  ) : order.status === "active" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-micro font-bold text-amber-800 border border-amber-200">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                      Waiting for SMS code...
                    </span>
                  ) : (
                    <Link
                      href={`/dashboard/orders/${order.id}`}
                      className="rounded-xl border border-line bg-cream/50 px-3 py-1.5 text-micro font-bold text-ink hover:bg-cream"
                    >
                      View Details
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
