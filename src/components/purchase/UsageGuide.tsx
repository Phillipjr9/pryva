import { helpLinks, type Instructions } from "@/lib/services/instructions";
import Link from "next/link";
import { guides, type GuideKey } from "@/lib/services/default-instructions";
export { orderGuide, type GuideKey } from "@/lib/services/default-instructions";

// Only show a platform hint for an unambiguous title. Never parse credential lines.
function platformHint(title: string) {
  const hints: [RegExp, string][] = [
    [/\b(gmail|google mail)\b/i, "Gmail: In the Gmail app, tap your profile picture → Add another account → Google. Use the full email address. If prompted for 2-Step Verification, generate your 6-digit code at https://2fa.run using your 2FA secret key."],
    [/\b(outlook|hotmail)\b/i, "Outlook or Hotmail: Open Outlook → Add account. Enter the full email address and continue through Microsoft sign-in."],
    [/\binstagram\b/i, "Instagram: In the account switcher, choose Add account → Log into existing account. Use the username without the @ sign. If 2FA is required, get your 6-digit verification code at https://2fa.run or https://2fa.live using your 2FA secret key."],
    [/\bfacebook\b/i, "Facebook: Choose Log into another account. Use the supplied email/phone or UID, and password. If Facebook prompts for two-factor authentication (2FA), copy your 2FA secret key and paste it into https://2fa.run (or https://2fa.live) to get your live 6-digit verification code."],
    [/\btiktok\b/i, "TikTok: Choose Log in → Use phone / email / username, then choose the tab matching the details supplied. For 2FA codes, generate your 6-digit code at https://2fa.run."],
    [/\b(twitter|x account)\b/i, "X (Twitter): Choose Sign in and use the supplied username or email. Don’t use the profile display name. If 2FA is requested, get your verification code at https://2fa.run."],
  ];
  const matches = hints.filter(([pattern]) => pattern.test(title));
  return matches.length === 1 ? matches[0][1] : undefined;
}

export function UsageGuide({ kind, reference, instructions, accountTitle, custom, compact = false }: {
  kind: GuideKey; custom?: Instructions; reference?: string; instructions?: string; accountTitle?: string; compact?: boolean;
}) {
  const guide = custom ?? guides[kind];
  const link = custom?.link && helpLinks[custom.link];
  const hint = !custom && kind === "accounts" && accountTitle ? platformHint(accountTitle) : instructions;
  const support = reference ? `/dashboard/support#ask=${encodeURIComponent(`I need help using order ${reference}. `)}` : "/dashboard/support";
  return <details open={!compact} className="rounded-2xl border border-lav-200 bg-lav-50 p-4 text-left text-ink">
    <summary className="cursor-pointer text-sm font-semibold text-lav-800">How to use your purchase · {guide.title}</summary>
    {hint && <p className="mt-3 text-sm font-medium">{hint}</p>}
    <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-2 marker:font-semibold marker:text-lav-700">
      {guide.steps.map((step, index) => <li key={index}>{step}</li>)}
    </ol>
    {link && <a href={link[1]} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm font-semibold text-lav-700 underline">{link[0]} ↗</a>}
    {kind === "proxies" && !compact && <Link prefetch={false} href="/dashboard/proxies" className="mt-3 inline-block text-sm font-semibold underline">Open proxy slots</Link>}
    <p className="mt-3 border-t border-lav-200 pt-3 text-meta text-ink-2"><Link prefetch={false} href={support} className="font-semibold text-lav-700 underline">Get help</Link> with your order reference only. Keep passwords, codes and QR images private.</p>
  </details>;
}
