import { storefrontHidden } from "@/lib/services/storefront";
import { visibleDigital } from "@/lib/services/visibility";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/identity/auth";
import { listedCodeOffers } from "@/lib/services/foxreload/code-orders";
import { CodePurchase } from "./CodePurchase";
export const dynamic = "force-dynamic";
export default async function DigitalCodesPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const user = await requireUser("/dashboard/digital-codes");
  const { product } = await searchParams;
  if (!product) redirect("/dashboard/services");
  const hidden = await storefrontHidden();
  const offers = listedCodeOffers().filter(offer => visibleDigital(hidden, offer.name, "codes"));
  if (!offers.some(offer => offer.id === product)) redirect("/dashboard/services");
  return <div className="min-w-0 space-y-6">
    <ServiceHeader icon={<ServiceIcon service="prepaid" size="sm" decorative />} title="Digital codes and game keys">
      Check the product and redemption region carefully. Current prices and availability are confirmed before payment.
    </ServiceHeader>
    {await maintenanceNotice("codes")}
    <CodePurchase userId={user.id} balance={user.availableWalletBalance} offers={offers} initialProduct={product} />
  </div>;
}
