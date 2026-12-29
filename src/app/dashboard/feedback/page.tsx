import type { Metadata } from "next";
import { requireUser } from "@/lib/identity/auth";
import { db } from "@/db";
import { contactMessages } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { FeedbackForm } from "./FeedbackForm";
import { Sparkle, MessageCircle, Shield, Check } from "@/components/icons";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Help us improve | Suggestions & Feedback",
  description: "Share feature requests, ideas, and suggestions to help us improve PryvaLogs.",
};

export const dynamic = "force-dynamic";

export default async function FeedbackPage() {
  const user = await requireUser("/dashboard/feedback");

  // Read previous suggestions/messages submitted by this user
  const userSuggestions = await db
    .select({
      id: contactMessages.id,
      topic: contactMessages.topic,
      message: contactMessages.message,
      status: contactMessages.status,
      createdAt: contactMessages.createdAt,
    })
    .from(contactMessages)
    .where(eq(contactMessages.userId, user.id))
    .orderBy(desc(contactMessages.createdAt))
    .limit(10);

  return (
    <div className="grid gap-6 max-w-4xl">
      <div>
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-lav-100 text-lav-700 dark:bg-lav-900/60 dark:text-lav-300">
            <Sparkle className="h-4 w-4" />
          </span>
          <span className="eyebrow">Product & Service Feedback</span>
        </div>
        <h1 className="mt-2 text-[1.6rem] font-bold tracking-tight text-ink sm:text-[1.85rem]">
          How can we improve PryvaLogs for you?
        </h1>
        <p className="mt-1 text-[0.9375rem] text-ink-2 leading-relaxed">
          Your suggestions directly decide what features, accounts, countries, and payment options we build next. Tell us what you want to see improved.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-line bg-white/80 dark:bg-[#140f22] p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-lav-700 dark:text-lav-300">💡 Feature requests</p>
          <p className="mt-1 text-meta text-ink-2">Tell us which accounts, apps or digital services you want added to the catalog.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white/80 dark:bg-[#140f22] p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-lav-700 dark:text-lav-300">⚡ Speed & Reliability</p>
          <p className="mt-1 text-meta text-ink-2">Share ideas to make instant OTP codes, rentals and eSIM delivery even smoother.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white/80 dark:bg-[#140f22] p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-lav-700 dark:text-lav-300">💬 User experience</p>
          <p className="mt-1 text-meta text-ink-2">Tell us about confusing screens, navigation ideas or payment methods you prefer.</p>
        </div>
      </div>

      <FeedbackForm user={{ name: user.name, email: user.email }} />

      {/* Previously submitted suggestions */}
      {userSuggestions.length > 0 && (
        <section className="mt-2">
          <h2 className="text-[1rem] font-bold text-ink mb-3">Your previous suggestions</h2>
          <div className="grid gap-3">
            {userSuggestions.map((item) => (
              <div key={item.id} className="rounded-2xl border border-line bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink">
                    {item.topic}
                  </span>
                  <span className="text-micro text-ink-3">
                    {new Date(item.createdAt).toLocaleDateString("en-NG", {
                      dateStyle: "medium",
                    })}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-2 whitespace-pre-wrap">
                  {item.message}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="rounded-2xl border border-lav-200/60 bg-cream/50 dark:bg-[#161026] p-4 text-xs text-ink-2 flex items-center justify-between flex-wrap gap-2">
        <span>Have an urgent question or order issue?</span>
        <Link href="/dashboard/support" className="font-bold text-lav-700 dark:text-lav-300 hover:underline">
          Open support ticket →
        </Link>
      </div>
    </div>
  );
}
