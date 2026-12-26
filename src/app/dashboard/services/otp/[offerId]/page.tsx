import { storefrontHidden } from "@/lib/services/storefront";
import { notFound as missingShop } from "next/navigation";
import { maintenanceNotice } from "@/components/purchase/MaintenanceNotice";
import { ServiceHeader } from "@/components/ServiceHeader";
import { CountryFlag } from "@/components/CountryFlag";
import { ListingArtwork } from "@/components/dashboard/ListingArtwork";
import { verificationArtwork } from "@/lib/services/numbers/verification-marks";
import { VERIFICATION_EXAMPLES } from "@/lib/services/service-explorer";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/identity/auth";
import { explorerCountry } from "@/lib/services/service-explorer";
import { findOtpCheckoutOffer } from "@/lib/services/numbers/otp-catalog";
import { PlanPurchase } from "@/components/purchase/PlanPurchase";

export const metadata: Metadata = { title: "SMS OTP verification checkout" };
export const dynamic = "force-dynamic";

export default async function AppOtpCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ offerId: string }>;
  searchParams: Promise<{ country?: string | string[]; from?: string | string[] }>;
}) {
  const [{ offerId }, query] = await Promise.all([params, searchParams]);
  const user = await requireUser("/dashboard/services");
  if ((await storefrontHidden()).includes("verification")) missingShop();
  const country = explorerCountry(query.country);
  // The return target is an allowlisted shelf, never an arbitrary URL.
  const backCategory = query.from === "numbers" ? "numbers" : "verification";
  if (!country || !/^otp-[a-f0-9]{24}$/.test(offerId)) {
    return <Unavailable countryCode={country?.code ?? null} backCategory={backCategory} />;
  }

  const { listing } = await findOtpCheckoutOffer(country.code, offerId);
  const back = `/dashboard/services?country=${country.code}&category=${backCategory}`;
  if (!listing) return <Unavailable countryCode={country.code} backCategory={backCategory} />;

  const brand = VERIFICATION_EXAMPLES.find((entry) => entry.name.toLowerCase() === listing.app.trim().toLowerCase());
  const artwork = brand ? { kind: "brand" as const, name: brand.brand } : verificationArtwork(listing.app);

  const purchasePlan = {
    ...listing.plan,
    name: listing.app,
    planLabel: `${listing.countryName} single-use verification`,
    region: country.code,
    stock: listing.stock ?? null,
    artwork,
  };

  return (
    <div className="grid min-w-0 gap-6">
      <ServiceHeader
        icon={<ListingArtwork artwork={artwork} name={listing.app} />}
        title={listing.app}
        href={back}
        back="Back to services"
      >
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <CountryFlag code={country.code} size={16} decorative />
          {listing.countryName}
        </span>
        {" · "}SMS OTP verification · Single-use SMS number · {listing.plan.duration}
      </ServiceHeader>

      {await maintenanceNotice("otp")}
      {listing.purchasable ? (
        <>
          <div role="note" className="flex items-start gap-3 rounded-2xl border border-line bg-white p-4 text-meta leading-relaxed text-ink-2 shadow-xs">
            <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-lav-100 text-lav-700 font-semibold text-micro">
              i
            </span>
            <span>
              This live app offer is rechecked before purchase. If the listing changes or delivery is uncertain,
              the order is held for review and your wallet is not charged.
            </span>
          </div>
          <PlanPurchase
            groups={[{ label: purchasePlan.planLabel, plans: [purchasePlan] }]}
            signedIn
            userId={user.id}
            walletBalance={user.availableWalletBalance ?? user.walletBalance}
            nextPath={back}
            otpOfferId={listing.id}
            artwork={artwork}
          />
        </>
      ) : (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-meta leading-relaxed text-amber-900">
          This app offer is no longer sellable at the listed price. No order was created and your wallet was not charged.
        </div>
      )}
    </div>
  );
}

function Unavailable({ countryCode, backCategory }: { countryCode: string | null; backCategory: "numbers" | "verification" }) {
  const back = countryCode ? `/dashboard/services?country=${countryCode}&category=${backCategory}` : "/dashboard/services";
  return (
    <div className="grid gap-4">
      <Link href={back} className="w-fit text-meta font-semibold text-lav-700 hover:underline">← Back to services</Link>
      <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-meta leading-relaxed text-amber-900">
        This app offer could not be confirmed from the live catalogue. It cannot be ordered or charged.
      </div>
    </div>
  );
}
