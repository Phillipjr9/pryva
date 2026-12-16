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
          Browse social and digital accounts, including email accounts such as Gmail and Outlook when listed. Search by provider below; shortcuts only show platforms on the loaded page. Check each listing for its age, features and delivery details. Prices are in Naira; country coverage is not filtered here and stock can change.
        </ServiceHeader>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/70 px-2.5 py-1 text-micro text-ink-3">
           Support reviews delivery issues
        </span>
      </div>

      <SavedServices hidden={await storefrontHidden()} key={user.id} userId={user.id} current="accounts" />
      <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-meta leading-relaxed text-amber-900">

        Accounts are delivered exactly as described. Some platforms restrict account transfers — you
        accept that risk when you buy.
        <Link href="/terms" className="ml-1 shrink-0 font-semibold underline underline-offset-2">
          Terms
        </Link>
      </p>

      {await maintenanceNotice("accounts")}
      <AccountsBrowser wallet={user.availableWalletBalance == null ? undefined : { userId: user.id, balance: user.availableWalletBalance }} purchaseEnabled={isMarketplaceCheckoutConfigured()} />

      <p className="text-meta text-ink-3">
        Wallet balance: <strong className="text-ink">{user.walletBalance.toLocaleString("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0 })}</strong>{" "}
        ·{" "}
        <Link href="/dashboard/wallet" className="inline-flex items-center gap-1 font-semibold text-lav-700 hover:underline">
          Top up
        </Link>
      </p>
    </div>
  );
}
