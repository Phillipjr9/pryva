import { notFound as missingShop } from "next/navigation";
import { storefrontHidden } from "@/lib/services/storefront";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { SavedServices } from "@/components/dashboard/SavedServices";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/identity/auth";
import { AccountsBrowser } from "@/app/(site)/accounts/AccountsBrowser";

import { isMarketplaceCheckoutConfigured } from "@/lib/services/accounts/marketplace-policy";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";

export const metadata: Metadata = { title: "Social & Digital Accounts" };

/**
 * The accounts catalogue, inside the dashboard shell.
 *
 * This used to be a link straight to the marketing page, so clicking it dropped
 * the sidebar, the wallet balance and the bottom tabs. The browser component is
 * reused as-is (it already talks to /api/accounts/*), and the marketing-only
 * sections — hero, trust strip — are left behind.
 */
export default async function DashboardAccountsPage() {
  const user = await requireUser("/dashboard/accounts");
  if ((await storefrontHidden()).includes("accounts")) missingShop();

  return (
    <div className="grid min-w-0 gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ServiceHeader icon={<ServiceIcon service="accounts" size="sm" decorative />} title="Social &amp; Digital Accounts">
          Choose a platform or search all account listings. Check the age, features and delivery details before buying.
        </ServiceHeader>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/70 px-2.5 py-1 text-micro text-ink-3">
           Support reviews delivery issues
        </span>
      </div>

      {await maintenanceNotice("accounts")}
      <AccountsBrowser wallet={user.availableWalletBalance == null ? undefined : { userId: user.id, balance: user.availableWalletBalance }} purchaseEnabled={isMarketplaceCheckoutConfigured()} />

      <SavedServices hidden={await storefrontHidden()} key={user.id} userId={user.id} current="accounts" />
      <p className="text-meta text-ink-3">
        Wallet balance: <strong className="text-ink">{user.walletBalance.toLocaleString("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0 })}</strong>{" "}
        ·{" "}
        <Link href="/dashboard/wallet" className="tap inline-flex items-center gap-1 font-semibold text-lav-700 hover:underline">
          Top up
        </Link>
      </p>
    </div>
  );
}
