import { storefrontHidden } from "@/lib/services/storefront";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import type { Metadata } from "next";
import { requireUser } from "@/lib/identity/auth";
import { ProxyShop } from "./ProxyShop";

export const metadata: Metadata = { title: "Residential proxies" };
export const dynamic = "force-dynamic";

export default async function DashboardProxiesPage() {
  const user = await requireUser("/dashboard/proxies");
  if ((await storefrontHidden()).includes("proxies")) return <ProxyShop manageOnly />;
  return <>{await maintenanceNotice("proxies")}<ProxyShop wallet={user.availableWalletBalance == null ? undefined : { userId: user.id, balance: user.availableWalletBalance }} /></>;
}
