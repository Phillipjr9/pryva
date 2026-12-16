import { storefrontHidden } from "@/lib/services/storefront";
import { notFound as unavailablePage } from "next/navigation";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DataPlansForm } from "./DataPlansForm";
import { requireUser } from "@/lib/identity/auth";
import { findDataPlan } from "@/lib/services/data/airtime";


export const dynamic = "force-dynamic";

export default async function DataPlansPage({ searchParams }: { searchParams: Promise<{ plan?: string | string[] }> }) {
  const user = await requireUser("/dashboard/data");
  if ((await storefrontHidden()).includes("data")) unavailablePage();
  const { plan } = await searchParams;
  const initialPlan = typeof plan === "string" ? findDataPlan(plan) : undefined;
  if (plan !== undefined && !initialPlan) notFound();

  return (
    <div className="space-y-6">
      <ServiceHeader icon={<ServiceIcon service="data" size="sm" decorative />} title="Data Plans">Compare current data bundles by network, bundle type and price. Browsing only — data purchases and airtime top-ups are not available yet.</ServiceHeader>
      <DataPlansForm key={initialPlan?.id ?? "all"} user={user} initialPlanId={initialPlan?.id} />
      <Link href="/dashboard/digital-catalog" className="inline-block text-meta font-semibold text-lav-700 underline">Explore the digital catalogue</Link>
    </div>
  );
}
