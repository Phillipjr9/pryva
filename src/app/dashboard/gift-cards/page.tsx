import { storefrontHidden } from "@/lib/services/storefront";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/identity/auth";
import { GiftCardsManager } from "./GiftCardsManager";

export const metadata: Metadata = { title: "Pryva gift cards" };
export const dynamic = "force-dynamic";

export default async function GiftCardsPage() {
  const user = await requireUser("/dashboard/gift-cards");
  if ((await storefrontHidden()).includes("gift-cards")) return <GiftCardsManager user={user} brandSalesEnabled={false} initialTab="redeem" redemptionOnly />;
  return <div className="space-y-6">
    <ServiceHeader icon={<ServiceIcon service="gift-cards" size="sm" decorative />} title="Pryva gift cards">
      Send or redeem Pryva wallet credit and review your gift-card history. <Link className="font-semibold text-lav-700 underline" href="/dashboard/services?category=gift-cards">Browse other gift cards</Link>.
    </ServiceHeader>
    {await maintenanceNotice("wallet")}
    <GiftCardsManager user={user} brandSalesEnabled={false} initialTab="create" />
  </div>;
}
