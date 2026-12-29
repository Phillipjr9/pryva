import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/site/ContactForm";
import { getCurrentUser } from "@/lib/identity/auth";
import { Sparkle, MessageCircle, Shield, ArrowRight } from "@/components/icons";

export const metadata: Metadata = {
  title: "Help us improve PryvaLogs | Feedback & Suggestions",
  description:
    "Tell us how we can improve our services, catalog, delivery speed, and platform for you.",
  alternates: { canonical: "/feedback" },
};

export const dynamic = "force-dynamic";

export default async function PublicFeedbackPage() {
  const user = await getCurrentUser().catch(() => null);

  return (
    <div className="min-h-screen bg-cream">
      <section className="py-14 sm:py-20">
        <div className="shell text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lav-100 text-lav-700 mb-3">
            <Sparkle className="h-6 w-6" />
          </div>
          <span className="eyebrow">Suggestions & Feature Requests</span>
          <h1 className="mt-3 text-[2.2rem] font-medium tracking-tight text-ink sm:text-[2.9rem]">
            How can we improve our service for you?
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-[1.0625rem] leading-relaxed text-ink-2">
            PryvaLogs is built around what you need. Tell us what new accounts, apps, payment methods or features you want to see, and how we can make our platform faster and better for you.
          </p>
        </div>
      </section>

      <section className="pb-20">
        <div className="shell max-w-3xl">
          <div className="grid gap-3 sm:grid-cols-3 mb-8">
            <div className="rounded-2xl border border-line bg-white p-5 text-center shadow-xs">
              <span className="text-xl">💡</span>
              <h2 className="mt-2 text-sm font-bold text-ink">Request a service</h2>
              <p className="mt-1 text-xs text-ink-2">Suggest new accounts, eSIM countries, or tools to add to our catalog.</p>
            </div>
            <div className="rounded-2xl border border-line bg-white p-5 text-center shadow-xs">
              <span className="text-xl">⚡</span>
              <h2 className="mt-2 text-sm font-bold text-ink">Improve delivery</h2>
              <p className="mt-1 text-xs text-ink-2">Share ideas on OTP delivery, SMS speed, or account verification.</p>
            </div>
            <div className="rounded-2xl border border-line bg-white p-5 text-center shadow-xs">
              <span className="text-xl">🤝</span>
              <h2 className="mt-2 text-sm font-bold text-ink">Direct impact</h2>
              <p className="mt-1 text-xs text-ink-2">Every submission is read and evaluated by our product and engineering team.</p>
            </div>
          </div>

          <div className="rounded-3xl border border-line bg-white p-6 sm:p-8 shadow-xs">
            <h2 className="text-lg font-bold text-ink mb-1">Share your advice or idea</h2>
            <p className="text-xs text-ink-2 mb-6">
              Fill out the form below. We will carefully review your feedback and use it to improve the service.
            </p>
            <ContactForm
              signedIn={Boolean(user)}
              defaultName={user?.name ?? ""}
              defaultEmail={user?.email ?? ""}
            />
          </div>

          {user && (
            <div className="mt-6 text-center">
              <Link href="/dashboard/feedback" className="text-meta font-semibold text-lav-700 hover:underline">
                Or submit from your dashboard feedback hub →
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
