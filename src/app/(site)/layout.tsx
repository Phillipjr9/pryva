import { storefrontHidden } from "@/lib/services/storefront";
import { PublicVisibilityProvider } from "@/components/site/PublishedService";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { CookieConsentBanner } from "@/components/site/CookieConsentBanner";
import { SiteSessionProvider } from "@/components/site/SiteSession";

/**
 * The public shell is prerendered and shared between visitors.
 *
 * Nothing in this layout may read the request — no `cookies()`, no `headers()`,
 * no `getCurrentUser()`. One such read here makes every page under `(site)` a
 * per-request render, which is what it used to be: the header looked up the
 * session, so the homepage could not be cached and a traffic spike landed on the
 * application instead of the edge. Who the visitor is gets answered in the
 * browser by `SiteSessionProvider`.
 *
 * ## Why `revalidate`, and why five minutes
 *
 * Several of these pages print what is configured — the homepage's "Ordering
 * configured · N of M plans" line, for one — and that comes from environment
 * variables.
 * A page prerendered with no expiry would keep whatever the build saw until the
 * next deployment; `/accounts` was bitten by exactly that once and is rendered
 * per request for it. A short expiry is the middle ground: the page is rebuilt
 * in the background at most once per window, by one request, and everyone else
 * is served the cached copy. Five minutes bounds how stale a configuration line
 * can be without turning a busy hour into a rebuild per visitor.
 *
 * The value must stay a literal number: Next reads it statically. Pages that
 * export `dynamic = "force-dynamic"` are unaffected and still render per request.
 */
export const revalidate = 300;

export default async function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <PublicVisibilityProvider hidden={await storefrontHidden()}>
    <SiteSessionProvider>
      <div className="relative flex min-h-screen flex-col overflow-x-clip">
        <div className="pointer-events-none fixed inset-0 -z-10 overflow-clip">
          <div className="absolute left-1/2 top-[-16rem] h-[40rem] w-[56rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-lav-300/40 via-lav-200/30 to-purple-200/25 blur-[140px]" />
          <div className="absolute right-[-10rem] top-[22rem] h-[32rem] w-[36rem] rounded-full bg-gradient-to-bl from-peach/50 via-lav-100/35 to-mint/30 blur-[130px]" />
          <div className="absolute left-[-12rem] top-[50rem] h-[34rem] w-[38rem] rounded-full bg-gradient-to-tr from-lav-200/35 via-peach/30 to-transparent blur-[140px]" />
          <div className="absolute right-[10%] bottom-[-8rem] h-[32rem] w-[44rem] rounded-full bg-gradient-to-tl from-lav-300/30 via-lav-100/25 to-peach/25 blur-[150px]" />
        </div>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
        >
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
        <CookieConsentBanner />
      </div>
    </SiteSessionProvider>
    </PublicVisibilityProvider>
  );
}
