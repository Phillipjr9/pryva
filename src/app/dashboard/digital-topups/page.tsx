import { storefrontHidden } from "@/lib/services/storefront";
import { visibleDigital } from "@/lib/services/visibility";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/identity/auth";
import { listedTopupOffers } from "@/lib/services/foxreload/topup-orders";
import { TopupPurchase } from "./TopupPurchase";
export const dynamic = "force-dynamic";
export default async function DigitalTopupsPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const user = await requireUser("/dashboard/digital-topups");
  const { product } = await searchParams;
  if (!product) redirect("/dashboard/services?category=topups");
  const hidden = await storefrontHidden();
  const offers = listedTopupOffers().filter(offer => visibleDigital(hidden, offer.name, "topups"));
  if (!offers.some(offer => offer.id === product)) redirect("/dashboard/services");
  return <div className="min-w-0 space-y-6">
    <ServiceHeader icon={<ServiceIcon service="topups" size="sm" decorative />} title="Account top-ups" href="/dashboard/services?category=topups" back="Account top-ups">
      Check the product, region and recipient carefully. Never enter a password or verification code here.
    </ServiceHeader>
    {await maintenanceNotice("topups")}
    <TopupPurchase userId={user.id} balance={user.availableWalletBalance} offers={offers} initialProduct={product} />
  </div>;
}
