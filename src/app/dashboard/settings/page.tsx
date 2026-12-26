import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { resendConfigured } from "@/lib/email/resend-config";
import { SettingsForm } from "./SettingsForm";
import { SecuritySection } from "./SecuritySection";
import { DangerZone } from "./DangerZone";
import { AccountDataPanel } from "./AccountDataPanel";

// The dashboard layout already provides the shell — nesting it here rendered a
// second sidebar inside the content column.
export const metadata = { title: "Settings" };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ require?: string; next?: string }>;
}) {
  const user = await requireUser("/dashboard/settings");
  const params = await searchParams;
  // Whether this account has a password at all: a Google-created account never
  // had one, so asking for it would make closing the account impossible for
  // exactly the people who signed up with Google.
  const account = await db.query.users.findFirst({
    where: eq(users.id, user.id),
    columns: { googleSubject: true },
  });
  // Set by `requireAdmin` when an administrator has no second factor yet: the
  // admin tools stay closed until the second factor exists, and the reason is
  // shown here rather than as a 403 on a page they cannot open.
  const needsSecondFactor = params.require === "2fa";

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-6">
      <header className="min-w-0">
        <p className="text-micro font-semibold uppercase tracking-[0.16em] text-lav-700">Your account</p>
        <h1 className="mt-1 text-[1.5rem] font-semibold tracking-tight text-ink sm:text-[1.7rem]">Settings</h1>
        <p className="mt-1 text-[0.875rem] leading-relaxed text-ink-2">Manage your details, sign-in options and privacy in one place.</p>
      </header>
      <nav aria-label="Settings sections" className="rounded-[1.5rem] border border-line bg-white p-3 sm:p-4">
        <p className="px-1 text-micro font-semibold uppercase tracking-[0.14em] text-ink-3">Jump to</p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
          {[["Profile", "#profile"], ["Appearance", "#appearance"], ["Email", "#sign-in-email"], ["Password", "#password"], ["Security", "#security"], ["Your data", "#your-data"], ["Close account", "#close-account"]].map(([label, href]) => <a key={href} href={href} className="flex min-h-11 items-center justify-center rounded-xl border border-line bg-cream/40 px-2 py-2 text-center text-meta font-semibold text-ink-2 transition-colors hover:border-lav-300 hover:bg-lav-50 hover:text-lav-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lav-600">{label}</a>)}
        </div>
      </nav>

      {needsSecondFactor && (
        <div
          role="status"
          className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[0.875rem] text-amber-900"
        >
          <p className="font-semibold">Administrator tools are locked until two-factor is on.</p>
          <p className="mt-1">
            Your account can approve withdrawals and issue refunds, so it needs a second factor
            before it can do either. Turn it on below
            {params.next ? ` and you will be returned to ${params.next}` : ""} — if this deployment
            has no two-factor key configured, tell the operator instead of trying again.
          </p>
        </div>
      )}

      <SettingsForm user={user} canSendVerification={resendConfigured()} />

      <SecuritySection user={user} />

      <AccountDataPanel />

      <DangerZone
        email={user.email}
        walletBalance={user.walletBalance}
        hasPassword={account?.googleSubject == null}
      />
    </div>
  );
}
