import { storefrontHidden } from "@/lib/services/storefront";
import { notFound as missingShop } from "next/navigation";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/identity/auth";
import { listedEsimOffers } from "@/lib/services/foxreload/esim-orders";
import { EsimPurchase } from "./EsimPurchase";
export const dynamic = "force-dynamic";
export default async function DigitalEsimsPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const user = await requireUser("/dashboard/digital-esims");
  if ((await storefrontHidden()).includes("esim")) missingShop();
  const { product } = await searchParams;
  if (!product) redirect("/dashboard/services?category=esim");
  const offers = listedEsimOffers();
  return <div className="min-w-0 space-y-6">
    <ServiceHeader icon={<ServiceIcon service="esim" size="sm" decorative />} title="Travel eSIMs" href="/dashboard/services?category=esim" back="eSIM">
      Check device compatibility, coverage, validity and activation restrictions carefully. Current prices and availability are confirmed before payment.
    </ServiceHeader>
    {await maintenanceNotice("digitalProfile")}
    <EsimPurchase userId={user.id} balance={user.availableWalletBalance} offers={offers} initialProduct={product} />
  </div>;
}
