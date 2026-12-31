import { Metadata } from "next";
import Link from "next/link";
import { serviceMap } from "@/lib/services/catalog";
import { ServiceIcon } from "@/components/ServiceIcon";

export const metadata: Metadata = {
  title: "Email OTP & Temporary Inboxes",
  description:
    "Free disposable inboxes and dedicated paid email OTP verification with live auto-refresh.",
};

export default function EmailOTPPage() {
  const service = serviceMap["email-otp"];

  if (!service) return <div>Service not found</div>;

  return (
    <div className="min-h-screen bg-cream">
      <section className="py-16 sm:py-20">
        <div className="shell">
          <div className="max-w-3xl">
            <ServiceIcon service="email-otp" size="lg" className="mb-5" />
            <span className="inline-block rounded-full bg-lav-100 px-4 py-1.5 text-meta font-semibold text-lav-700 mb-4">
              {service.eyebrow}
            </span>
            <h1 className="service-hero-title">
              {service.tagline}
            </h1>
            <p className="mt-6 text-[1.125rem] text-ink-2 leading-relaxed">{service.description}</p>
          </div>
        </div>
      </section>

      {/* Free vs Paid Overview */}
      <section className="pb-12">
        <div className="shell">
          <div className="grid gap-6 md:grid-cols-2">
            {/* Free Disposable Email */}
            <div className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:p-8">
              <div>
                <span className="rounded-full bg-emerald-200/70 px-3 py-1 text-micro font-semibold uppercase tracking-wider text-emerald-900">
                  Free Disposable
                </span>
                <h2 className="mt-4 text-[1.375rem] font-semibold text-emerald-950">
                  Daily Free Inbox
                </h2>
                <p className="mt-2 text-[0.9375rem] leading-relaxed text-emerald-900">
                  One free temporary address per day for signed-in accounts. Receive a verification code, read it instantly, and discard when finished.
                </p>
                <ul className="mt-4 space-y-1.5 text-[0.875rem] text-emerald-900">
                  <li>• Instant creation with zero wallet debit</li>
                  <li>• Auto-polling every 15 seconds</li>
                  <li>• Ideal for throwaway tests and signups</li>
                </ul>
              </div>
              <div className="mt-6">
                <Link href="/dashboard/inbox" className="btn btn-primary !px-4 !py-2 !text-[0.875rem]">
                  Open Free Inbox
                </Link>
              </div>
            </div>

            {/* Paid Email OTP */}
            <div className="flex flex-col justify-between rounded-2xl border border-lav-200 bg-lav-50 p-6 sm:p-8">
              <div>
                <span className="rounded-full bg-lav-200 px-3 py-1 text-micro font-semibold uppercase tracking-wider text-lav-900">
                  Dedicated Email OTP
                </span>
                <h2 className="mt-4 text-[1.375rem] font-semibold text-ink">
                  Dedicated Paid Email Verification
                </h2>
                <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">
                  Dedicated domain email addresses for high-assurance OTP verification across popular apps and services.
                </p>
                <ul className="mt-4 space-y-1.5 text-[0.875rem] text-ink-2">
                  <li>• Choose specific email domains or app providers</li>
                  <li>• Automatic code extraction and 24-hour activation lifetime</li>
                  <li>• Seamless wallet checkout & live catalog availability</li>
                </ul>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/dashboard/inbox" className="btn btn-primary !px-4 !py-2 !text-[0.875rem]">
                  Buy Email OTP
                </Link>
                <Link href="/services/global" className="btn border border-line bg-white !px-4 !py-2 !text-[0.875rem] text-ink">
                  Browse Catalog
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Highlights */}
      <section className="pb-16">
        <div className="shell">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {service.highlights.map((highlight, index) => (
              <div key={index} className="rounded-2xl border border-line bg-white p-6">
                <h3 className="text-[1.125rem] font-semibold text-ink mb-3">{highlight.title}</h3>
                <p className="text-[0.875rem] text-ink-2 leading-relaxed">{highlight.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Warning Notice */}
      <section className="pb-16">
        <div className="shell max-w-3xl">
          <div className="rounded-2xl border border-line bg-white p-6">
            <h2 className="text-[1.125rem] font-semibold text-ink mb-3">
              Read this before using any temporary address
            </h2>
            <p className="text-[0.875rem] text-ink-2 leading-relaxed">
              A temporary inbox is for a code you need once. Nothing is kept once it is discarded or expires. It is not a mailbox you will get back:
              when it is discarded, or when it expires, anything sent to that address is gone and
              there is no way to recover it. Do not use one for a bank, a primary email account, or
              any service you might need to reset a password on later — a password reset sent to a
              dead address locks you out for good.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="pb-20">
        <div className="shell max-w-3xl">
          <h2 className="text-[1.75rem] font-semibold text-ink mb-8">FAQ</h2>
          <div className="space-y-4">
            {service.faqs.map((faq, index) => (
              <div key={index} className="rounded-2xl border border-line bg-white p-6">
                <h3 className="text-[1rem] font-semibold text-ink mb-3">{faq.q}</h3>
                <p className="text-[0.875rem] text-ink-2 leading-relaxed">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
