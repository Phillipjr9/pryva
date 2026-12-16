import { notFound as missingShop } from "next/navigation";
import { storefrontHidden } from "@/lib/services/storefront";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { requireUser } from "@/lib/identity/auth";
import { starsSalesConfigured } from "@/lib/services/foxreload/stars-orders";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { TelegramProducts } from "./TelegramProducts";

export const dynamic = "force-dynamic";
export default async function TelegramStarsPage() {
  const user = await requireUser("/dashboard/telegram-stars");
  if ((await storefrontHidden()).includes("stars")) missingShop();
  const premium = !(await storefrontHidden()).includes("subscriptions");
  return <div className="min-w-0 space-y-6">
    <ServiceHeader icon={<ServiceIcon service="topups" size="sm" decorative />} title="Telegram" href="/dashboard/services" back="Marketplace">
      Send Stars to a Telegram username. Confirm the recipient carefully before paying.
    </ServiceHeader>
    {await maintenanceNotice("stars")}
    <TelegramProducts premium={premium} userId={user.id} balance={user.availableWalletBalance} available={!financialActionsUnavailable() && starsSalesConfigured()} />
  </div>;
}
