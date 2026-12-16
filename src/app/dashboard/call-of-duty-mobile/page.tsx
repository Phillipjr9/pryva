import { storefrontHidden } from "@/lib/services/storefront";
import { notFound as unavailablePage } from "next/navigation";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import { requireUser } from "@/lib/identity/auth";
import { CallOfDutyBrowser } from "./CallOfDutyBrowser";

export const dynamic = "force-dynamic";

export default async function CallOfDutyMobilePage() {
  await requireUser("/dashboard/call-of-duty-mobile");
  if ((await storefrontHidden()).includes("games")) unavailablePage();
  return <div className="min-w-0 space-y-6">
    <ServiceHeader icon={<ServiceIcon service="games" size="sm" decorative />} title="Call of Duty: Mobile CP" href="/dashboard/services?category=games" back="Games &amp; gaming">
      Browse Activision CP top-ups by the region where your account is registered.
    </ServiceHeader>
    <p role="note" className="rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-meta leading-relaxed text-amber-900">For the Activision version only, not Garena. Choose your account region carefully. Reported stock does not guarantee checkout; only reviewed products can be ordered.</p>
    <CallOfDutyBrowser />
  </div>;
}
