"use client";

import Link from "next/link";
import { useRef, useState } from "react";

/** Mount only for a current server retail offer, never a catalogue price.
 * Key by offer ID so changing the offer clears the previous confirmation. */
export function MobileCheckout({ offer, available }: {
  offer: { id: string; requestId: string; label: string; network: string; totalNgn: number; expiresAt: number };
  available: number;
}) {
  return <CheckoutAttempt key={JSON.stringify(offer)} offer={offer} available={available} />;
}

function CheckoutAttempt({ offer, available }: Parameters<typeof MobileCheckout>[0]) {
  const [phone, setPhone] = useState("");
  const [stage, setStage] = useState<"edit" | "confirm" | "sending" | "review" | "delivered" | "expired">("edit");
  const submitted = useRef(false);
  const total = `₦${offer.totalNgn.toLocaleString("en-NG")}`;
  async function pay() {
    if (stage !== "confirm" || submitted.current) return;
    if (!Number.isSafeInteger(offer.totalNgn) || offer.totalNgn <= 0 || offer.totalNgn > 2_147_483_647 ||
        !Number.isSafeInteger(available) || available < offer.totalNgn || !offer.id || !offer.requestId ||
        !Number.isSafeInteger(offer.expiresAt) || offer.expiresAt <= Date.now()) return setStage("expired");
    submitted.current = true;
    setStage("sending");
    try {
      const response = await fetch("/api/airtime/purchase", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", redirect: "error",
        body: JSON.stringify({ offerId: offer.id, expectedTotalNgn: offer.totalNgn, phone, requestId: offer.requestId }),
      });
      const body = await response.json();
      if (response.ok && body.status === "delivered" && body.requestId === offer.requestId) return setStage("delivered");
      if (response.status === 409 && body.code === "quote_expired") return setStage("expired");
    } catch { /* A lost response is not permission to submit again. */ }
    setStage("review");
  }
  return <section className="space-y-3 rounded-xl border border-line bg-white p-4">
    <h2 className="font-semibold">{offer.network} · {offer.label}</h2>
    <p>Wallet total: <strong>{total}</strong></p>
    {stage === "confirm" && available < offer.totalNgn ? <Link href="/dashboard/wallet">Balance changed. Top up your wallet</Link> :
      available < offer.totalNgn && stage === "edit" ? <Link href="/dashboard/wallet">Top up your wallet</Link> : stage === "edit" ? <>
      <label className="block">Recipient phone number
        <input className="mt-1 block w-full rounded-lg border border-line p-3" type="tel" inputMode="numeric" autoComplete="off" maxLength={11} placeholder="08012345678" value={phone} onChange={e => setPhone(e.target.value)} />
      </label>
      <button type="button" className="btn btn-primary" disabled={!/^0[789][01]\d{8}$/.test(phone)} onClick={() => setStage("confirm")}>Review purchase</button>
    </> : stage === "confirm" ? <>
      <p>Send to <strong>{phone}</strong> on {offer.network}? Check the current network, especially for a ported number. Delivery cannot be undone.</p>
      <button type="button" className="btn btn-ghost" onClick={() => setStage("edit")}>Edit number</button>
      <button type="button" className="btn btn-primary" onClick={pay}>Pay {total}</button>
    </> : <p role="status">{stage === "sending" ? "Checking delivery…" : stage === "expired" ? "Offer expired. Get a fresh price before paying." : <>
      {stage === "delivered" ? "Delivered. Check the balance on the selected SIM." : "Delivery not confirmed. Check your orders before trying again."} <Link className="underline" href="/dashboard/orders">View orders</Link>
    </>}</p>}
  </section>;
}
