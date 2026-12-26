import { storefrontHidden } from "@/lib/services/storefront";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { CountryFlag } from "@/components/CountryFlag";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/identity/auth";
import { findPlan } from "@/lib/services/catalog";
import { isPlanFulfillable } from "@/lib/services/fulfillment";
import { isRentalOrderingUnconfigured } from "@/lib/services/numbers/number-availability";
import { canPreviewPlan, explorerCountry } from "@/lib/services/service-explorer";
import { PlanPurchase } from "@/components/purchase/PlanPurchase";

export const metadata: Metadata = { title: "Plan details" };
export const dynamic = "force-dynamic";

export default async function DashboardPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ country?: string | string[] }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const user = await requireUser("/dashboard/services");
  const country = explorerCountry(query.country);
  const plan = findPlan(slug);
  if (!country || !plan || !canPreviewPlan(plan, country.code)) notFound();

  const category = plan.service === "email-otp" ? "email" : plan.service;
  if ((await storefrontHidden()).includes(category === "numbers" && !slug.startsWith("rent-") ? "verification" : category)) notFound();
  const back = `/dashboard/services?country=${country.code}&category=${category}`;

  /**
   * The fulfilment allowlist is the single source of truth for what can be sold.
   * A plan outside it has no supplier path, so this page offers no way to pay for
   * it — the same rule `/api/orders` enforces server-side.
   */
  const fulfillable = isPlanFulfillable(plan.slug);

  return (
    <div className="grid min-w-0 gap-6">
      <ServiceHeader icon={<ServiceIcon service="numbers" size="sm" decorative />} title={plan.name} href={back} back="Back to services">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <CountryFlag code={country.code} size={16} decorative />
          {country.name}
        </span>
        {" · "}{plan.planLabel} · {plan.duration}
      </ServiceHeader>

      {await maintenanceNotice(plan.slug.startsWith("rent-") ? "rentals" : "otp")}
      {fulfillable ? (
        <>
          <div role="note" className="flex items-start gap-3 rounded-2xl border border-line bg-white p-4 text-meta leading-relaxed text-ink-2 shadow-xs">
            <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-lav-100 text-lav-700 font-semibold text-micro">
              i
            </span>
            <span>
              Availability is checked before an order is charged. Your verification code
              appears in the order details as soon as it arrives.
            </span>
          </div>
          <PlanPurchase
            groups={[{ label: plan.planLabel, plans: [plan] }]}
            signedIn
            userId={user.id}
            walletBalance={user.availableWalletBalance ?? user.walletBalance}
            nextPath={back}
            unavailableSlugs={isRentalOrderingUnconfigured(plan.slug) ? [plan.slug] : []}
          />
        </>
      ) : (
        <>
          <div role="note" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-meta leading-relaxed text-amber-900">
            This plan cannot be delivered yet, so it cannot be ordered or charged.
          </div>
          <div className="rounded-2xl border border-line bg-white p-6 text-[0.8125rem] text-ink-2">
            <Link href="/virtual-numbers" className="font-semibold text-lav-700 hover:underline">
              See the number plans available now →
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
