import "server-only";
import Link from "next/link";
import { salesPaused, type Lane } from "@/lib/services/sales-controls";

// Leave the rest of the page mounted: it may contain a pending attempt,
// already-purchased slots, a redemption form or an existing receipt.
export async function maintenanceNotice(route: Lane | "digitalProfile" | "travelProfile") {
  const paused = route === "digitalProfile" ? await salesPaused("esim", "source:foxreload")
    : route === "travelProfile" ? await salesPaused("esim", "source:bitcall") : await salesPaused(route);
  if (!paused) return null;
  return <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
    <strong>{route === "wallet" ? "New wallet gift cards are paused. Existing codes can still be redeemed." : "New purchases are paused for maintenance."}</strong>{" "}
    Already paid? <Link prefetch={false} href="/dashboard/orders" className="font-semibold underline">Check your orders</Link> instead of paying again.
  </div>;
}
