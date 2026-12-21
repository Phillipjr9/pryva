"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatNaira } from "@/lib/services/catalog";

// Only the authenticated POST can decide eligibility and commit a credit.
export function AutomaticRefund({ orderId, amount, due, noExpiry = false }: {
  orderId: string; amount: number; due: boolean; noExpiry?: boolean;
}) {
  const router = useRouter();
  const refresh = router.refresh;
  const [delivered, setDelivered] = useState(false);
  const refundBusy = useRef(false);
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundedNow, setRefundedNow] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if ((!due && !retry) || delivered || refundedNow) return;
    let stopped = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      if (stopped) return;
      // Don't poll in a background tab; the scheduled worker remains independent.
      if (document.hidden || refundBusy.current) {
        timer = setTimeout(check, 60_000);
        return;
      }
      refundBusy.current = true;
      setRefunding(true);
      setRefundError(null);
      tries++;
      let throttled = false;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/refund`, {
          method: "POST", cache: "no-store", redirect: "error",
        });
        const data = await response.json();
        if (stopped) return;
        if ((response.ok && data.ok) || data.settled) {
          setRefundedNow(true);
          refresh();
          return;
        }
        if (data.delivered) {
          setDelivered(true);
          refresh();
          return;
        }
        throttled = response.status === 429;
        if (!data.pending && response.status < 500 && !throttled) {
          setRefundError(data.error || "Check your order status before retrying.");
          return;
        }
      } catch { /* A lost response can be retried against the same order. */ }
      finally {
        refundBusy.current = false;
        if (!stopped) setRefunding(false);
      }
      if (stopped) return;
      // Retry quickly at first, then at a lower rate to leave room under the
      // per-account refund limit. This only helps while the page stays open;
      // it is not a substitute for the independent scheduled sweep.
      if (tries >= 3) setRefundError("Refund not confirmed yet. Automatic checks will continue while this page is open; contact support if the delay continues.");
      timer = setTimeout(check, !throttled && tries < 3 ? tries * 45_000 : 5 * 60_000);
    }
    timer = setTimeout(check, 0);
    return () => { stopped = true; clearTimeout(timer); };
  }, [due, orderId, retry, refresh, delivered, refundedNow]);

  if (refundedNow) return <p role="status">Refunded · Check your wallet activity.</p>;
  if (delivered) return <p role="status">A code arrived. Open the order to view it.</p>;
  return <div className="mt-2 text-meta text-ink-2">
    <p>{due ? "Checking for a late code or a refund." : "No code by expiry? We’ll check automatically."} We verify the final delivery status and matching payment before returning {formatNaira(amount)} to your wallet.</p>
    {due && !refundError && <p role="status" className="mt-2 text-lav-700">{refunding ? "Checking refund…" : "Awaiting confirmation · automatic checks on"}</p>}
    {(noExpiry || refundError) && <button type="button" onClick={() => setRetry(n => n + 1)} disabled={refunding} className="btn btn-ghost mt-3">Check refund status</button>}
    {refundError && <p role="alert" className="mt-2 text-rose-600">{refundError}</p>}
  </div>;
}
