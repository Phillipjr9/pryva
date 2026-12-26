"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Check, ArrowRight } from "@/components/icons";

/**
 * The activation material for an eSIM order.
 * Shows the QR code, activation string, and ICCID clearly without extra noise.
 */
export function EsimProfile({
  orderId,
  qrDataUrl,
  activationCode,
  installUrl,
  iccid,
  pending,
}: {
  orderId: string;
  qrDataUrl?: string | null;
  activationCode: string | null;
  installUrl: string | null;
  iccid: string | null;
  pending: boolean;
  productName?: string | null;
  planLabel?: string | null;
  region?: string | null;
}) {
  const router = useRouter();
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedIccid, setCopiedIccid] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function copyCode() {
    if (!activationCode) return;
    try {
      await navigator.clipboard.writeText(activationCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2_500);
    } catch {
      setMessage("Select the code and copy it manually.");
    }
  }

  async function copyIccid() {
    if (!iccid) return;
    try {
      await navigator.clipboard.writeText(iccid);
      setCopiedIccid(true);
      setTimeout(() => setCopiedIccid(false), 2_500);
    } catch {
      setMessage("Select the ICCID and copy it manually.");
    }
  }

  async function checkDelivery() {
    setChecking(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/esim/orders/${encodeURIComponent(orderId)}/complete`, { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; delivered?: boolean; message?: string; error?: string };
      if (payload.delivered) {
        router.refresh();
        return;
      }
      setMessage(payload.message ?? payload.error ?? "Still provisioning. Try again in a moment.");
    } catch {
      setMessage("We couldn't reach the server. Try again in a moment.");
    } finally {
      setChecking(false);
    }
  }

  if (pending) {
    return (
      <div className="grid gap-3">
        <p className="text-[0.875rem] leading-relaxed text-ink-2">
          Your eSIM is being provisioned. Your activation details will appear here once ready.
        </p>
        <button
          type="button"
          onClick={checkDelivery}
          disabled={checking}
          className="inline-flex w-fit items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-meta font-semibold text-ink hover:border-lav-300 disabled:opacity-60"
        >
          {checking ? "Checking…" : "Check delivery"}
        </button>
        {message ? <p className="text-meta text-ink-2">{message}</p> : null}
      </div>
    );
  }

  if (!activationCode) {
    return (
      <p className="text-[0.875rem] text-ink-2">
        This order has no activation code on file. Contact support with the reference above.
      </p>
    );
  }

  return (
    <div className="grid gap-4">
      {/* QR Code and Quick Scan */}
      {qrDataUrl ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-white p-4 sm:flex-row sm:items-start sm:gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL has no optimiser path */}
          <img
            src={qrDataUrl}
            alt="eSIM installation QR code"
            width={176}
            height={176}
            className="h-[176px] w-[176px] shrink-0 rounded-xl border border-line bg-white p-2"
          />
          <div className="min-w-0">
            <p className="text-[0.875rem] leading-relaxed text-ink-2">
              Point your phone&apos;s camera at this code and follow the prompt — that is the whole install. If the camera will not read it, paste the activation code instead.
            </p>
            {installUrl ? (
              <a
                href={installUrl}
                rel="noreferrer noopener"
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-lav-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition-all hover:bg-lav-800"
              >
                <span>One-tap direct install</span>
                <ArrowRight width={14} height={14} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Manual Activation Code */}
      <div>
        <p className="text-micro font-semibold uppercase tracking-[0.14em] text-ink-3">Activation code</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-cream/60 px-3 py-2.5 font-mono text-[0.8125rem] text-ink select-all">
            {activationCode}
          </code>
          <button
            type="button"
            onClick={copyCode}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-lav-700 px-4 text-xs font-semibold text-white shadow-xs transition-all hover:bg-lav-800"
          >
            {copiedCode ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
            <span>{copiedCode ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {/* Installation Steps */}
      <ol className="grid list-decimal gap-1.5 pl-5 text-[0.875rem] leading-relaxed text-ink-2">
        <li>{qrDataUrl ? "Scan the QR above, or open Settings → Mobile data and choose “Add eSIM”." : "Open Settings → Mobile data and choose “Add eSIM”."}</li>
        <li>Without a scanner, pick “Enter details manually” and paste the code above.</li>
        <li>Label the line eSIM and turn on data roaming while you travel.</li>
      </ol>

      {/* SIM Number (ICCID) */}
      {iccid && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-cream/30 p-3">
          <p className="font-mono text-xs font-semibold text-ink select-all">ICCID: {iccid}</p>
          <button
            type="button"
            onClick={copyIccid}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-semibold text-ink-2 hover:bg-cream"
          >
            {copiedIccid ? <Check width={12} height={12} aria-hidden="true" /> : <Copy width={12} height={12} aria-hidden="true" />}
            <span>{copiedIccid ? "Copied" : "Copy ICCID"}</span>
          </button>
        </div>
      )}

      {message ? <p className="text-meta text-ink-2">{message}</p> : null}
    </div>
  );
}
