import { storefrontHidden } from "@/lib/services/storefront";
import Link from "next/link";
import { InboxManager } from "./InboxManager";
import { requireUser } from "@/lib/identity/auth";
import { ServiceIcon } from "@/components/ServiceIcon";
import { ServiceHeader } from "@/components/ServiceHeader";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Temporary inbox · Pryva",
};

export default async function InboxPage() {
  await requireUser("/dashboard/inbox");

  const hidden = await storefrontHidden();
  if (hidden.includes("email")) return <InboxManager manageOnly />;
  return (
    <div className="space-y-6">
      <ServiceHeader icon={<ServiceIcon service="email-otp" size="sm" decorative />} title="Temporary inbox">
        A free inbox for reading one verification code. Create it, use the address, and discard it
        when you are done — nothing is stored afterwards.
      </ServiceHeader>
      {!hidden.includes("accounts") && <div role="note" className="rounded-xl border border-lav-200 bg-lav-50/60 p-4 text-meta leading-relaxed text-ink-2">
        <p><strong className="text-ink">Looking to buy an email account?</strong> Paid email accounts, including Gmail and others when listed, are separate from this free temporary inbox. Availability and checkout depend on the listing.</p>
        <Link href="/dashboard/accounts" className="tap mt-2 inline-block font-semibold text-lav-700 underline underline-offset-2">Browse email accounts</Link>
      </div>}
      <InboxManager />
    </div>
  );
}
