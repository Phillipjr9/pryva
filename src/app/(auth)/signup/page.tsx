import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";
import { getCurrentUser } from "@/lib/identity/auth";
import { redirect } from "next/navigation";
import { safeRedirectPath } from "@/lib/platform/safe-redirect";
import { planDestination } from "@/lib/content/plan-destination";
import { normalizeReferralCode } from "@/lib/content/referral-code";
import { turnstileSiteKey } from "@/lib/platform/turnstile";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";
import { ArrowRight } from "@/components/icons";

export const metadata: Metadata = {
  title: "Create your account",
  description:
    "Create a free PryvaLogs account and start buying virtual numbers, eSIM data, residential proxies and email OTP in Naira.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; plan?: string; ref?: string }>;
}) {
  const user = await getCurrentUser();
  const { next, error, plan, ref } = await searchParams;
  // `?plan=` arrives from every "Get started" button on the catalog pages. An
  // explicit `next` still wins; otherwise the chosen plan decides where the
  // visitor lands, so their selection survives signup instead of being dropped.
  const safeNext = next
    ? safeRedirectPath(next)
    : safeRedirectPath(planDestination(plan), "/dashboard");

  if (user) redirect(safeNext);

  return (
    <div className="glass-panel mx-auto w-full max-w-md rounded-[1.75rem] p-6 shadow-[var(--shadow-card)] sm:p-8">
      {isPreviewDatabase() && (
        <div className="mb-6 rounded-2xl border border-lav-200 bg-lav-50/80 p-3.5 text-center">
          <p className="text-micro font-medium text-lav-800">Preview mode active</p>
          <a
            href={`/api/auth/demo?next=${encodeURIComponent(safeNext)}`}
            className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-lav-700 px-4 py-2 text-meta font-semibold text-white shadow-xs transition-colors hover:bg-lav-800"
          >
            1-Click Demo Sign In
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      )}
      <AuthForm
        mode="signup"
        next={safeNext}
        errorParam={error ?? null}
        refCode={normalizeReferralCode(ref)}
        turnstileSiteKey={turnstileSiteKey()}
      />
    </div>
  );
}
