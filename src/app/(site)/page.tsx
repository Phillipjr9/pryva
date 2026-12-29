import { PublishedService } from "@/components/site/PublishedService";
import { HomeReviews } from "@/components/site/HomeReviews";
import Image from "next/image";
import { SiteLink as Link } from "@/components/site/SiteLink";
import type { Metadata } from "next";
import { PHOTOS } from "@/lib/platform/photos";
import { Reveal } from "@/components/ui/Reveal";
import { HomeMotion } from "@/components/ui/HomeMotion";
import { FaqAccordion } from "@/components/ui/FaqAccordion";
import { ServiceIcon } from "@/components/ServiceIcon";
import { BrandIcon } from "@/components/BrandIcon";
import { PLATFORM_SHOWCASE } from "@/lib/content/platform-showcase";
import {
  ArrowRight,
  ArrowUpRight,
  Bolt,
  Card,
  Check,
  Clock,
  Lock,
  Phone,
  Receipt,
  Shield,
  Sparkle,
  Wallet,
} from "@/components/icons";
import { formatNaira, plansFor, serviceMap, services } from "@/lib/services/catalog";
import { isNumberPlanOrderingConfigured } from "@/lib/services/numbers/number-availability";
import { CountryFlag } from "@/components/CountryFlag";
import { hasCountryFlag } from "@/lib/platform/countries";
import { StickyMobileCta } from "@/components/site/StickyMobileCta";
import { BrandMark } from "@/components/brand/BrandLockup";
import { VisitorLink, VisitorText } from "@/components/site/SiteSession";

export const metadata: Metadata = {
  title: "PryvaLogs — Virtual numbers, eSIMs and proxies for Nigeria",
  description:
    "Explore plans for virtual numbers, eSIM data, residential proxies, email OTP and digital accounts, priced in Naira.",
  alternates: { canonical: "/" },
  other: {
    "gridinsoft-key": "8bmojscjo3jigdtd24hkaujyy3qj7b2txbqud8jd0irj26j1yvn2hdb4q6iwtcoy",
  },
  openGraph: {
    title: "PryvaLogs — Virtual numbers, eSIMs and proxies for Nigeria",
    description:
      "Explore numbers, eSIM data, residential proxies, inboxes and digital accounts, priced in Naira.",
    url: "/",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "PryvaLogs — numbers, eSIMs and proxies, priced in Naira",
      },
    ],
  },
};

const features = [
  {
    title: "Pay in Naira, properly",
    body: "Top up at checkout, then spend from a balance you control.",
    icon: Card,
    span: "md:col-span-3",
    tone: "cream" as const,
  },
  {
    title: "Support for delivery issues",
    body: "Contact support with your order reference when delivery needs review.",
    icon: Shield,
    span: "md:col-span-3",
    tone: "lav" as const,
  },
  {
    title: "Delivered automatically",
    body: "Check the order page for delivery and contact support if an outcome needs review.",
    icon: Bolt,
    span: "md:col-span-2",
    tone: "white" as const,
  },
  {
    title: "Explore the catalog",
    body: "Compare plan types and prices; provider compatibility has not been verified.",
    icon: Phone,
    span: "md:col-span-2",
    tone: "white" as const,
  },
  {
    title: "Review plan details",
    body: "The catalog lists single-use and rental options, with the delivery window shown before you pay.",
    icon: Clock,
    span: "md:col-span-2",
    tone: "white" as const,
  },
];

const steps = [
  {
    n: "01",
    title: "Create an account",
    body: "Sign up with your name, email and password, or use an available sign-in option.",
  },
  {
    n: "02",
    title: "Fund your wallet in Naira",
    body: "Top up at checkout. Your wallet is credited once payment is confirmed.",
  },
  {
    n: "03",
    title: "Choose what you need",
    body: "Browse the catalog and check the current feature availability before ordering.",
  },
  {
    n: "04",
    title: "Keep your reference",
    body: "Contact support with the reference if an existing delivery needs review.",
  },
];


const faqs = [
  {
    q: "Do I need a dollar card to use PryvaLogs?",
    a: "No. Prices are shown in Naira and available payment methods appear at checkout.",
  },
  {
    q: "What happens if a verification code never arrives?",
    a: "Contact support with your order reference. Live order refunds require verification of the provider outcome.",
  },
  {
    q: "Are the virtual numbers real or VoIP?",
    a: "Numbers are intended for receiving SMS verification codes. Compatibility with any specific platform is not guaranteed, so check its rules before you rely on a number.",
  },
  {
    q: "Can I keep the same number for longer than one code?",
    a: "Yes. Rental plans keep the same number for 30 or 90 days, and you can re-read incoming codes while the rental is active.",
  },
  {
    q: "How quickly does delivery happen?",
    a: "When a number is provisioned, your order page checks for a code. Delivery depends on the provider and the platform sending it.",
  },
  {
    q: "Which platforms work best with PryvaLogs numbers?",
    a: "Compatibility varies by platform and cannot be guaranteed. Numbers are intended for receiving SMS verification codes.",
  },
];

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((faq) => ({
    "@type": "Question",
    name: faq.q,
    acceptedAnswer: { "@type": "Answer", text: faq.a },
  })),
};

/**
 * Prerendered, and the same for every visitor.
 *
 * This page used to call `getCurrentUser()` to decide where three links pointed,
 * and that single cookie read made the homepage a per-request render: it could
 * not be cached, so every visitor in a traffic spike cost a function invocation
 * before any HTML was sent. Nothing here reads the request now. The markup is
 * the signed-out version; `VisitorLink` and `VisitorText` correct the few places
 * that differ once the browser knows the visitor is signed in.
 *
 * Not `async` on purpose — there is nothing to wait for, and a stray `await` on
 * request data is how the page would quietly become dynamic again.
 * `src/test/public-shell-static.test.tsx` holds that line.
 */
export default function HomePage() {
  const numberPlans = plansFor("numbers");
  const configuredNumbers = numberPlans.filter((plan) => isNumberPlanOrderingConfigured(plan.slug)).length;
  const numberFulfilment = configuredNumbers > 0
    ? `${configuredNumbers} of ${numberPlans.length} plans set up`
    : "Ordering unavailable";

  // A dashboard-only service is linked through sign-in, which brings a signed-out
  // visitor back to the right page and forwards a signed-in one straight there.
  const signedOutHref = (href: string) =>
    href.startsWith("/dashboard") ? `/login?next=${encodeURIComponent(href)}` : href;

  return (
    <>
      <script
        type="application/ld+json"
        // FAQ markup is static and authored here, not user input.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />

      {/* ---------- HERO ---------- */}
      <section className="relative overflow-hidden pb-12 pt-4 sm:pb-16 sm:pt-10">
        {/* keep the ambient glows light so the mobile first paint stays cheap */}
        <div className="aurora pointer-events-none absolute -left-20 -top-16 h-48 w-48 rounded-full bg-lav-200/50 blur-[60px] sm:h-[18rem] sm:w-[18rem]" />
        <div className="aurora aurora-slow pointer-events-none absolute -right-20 top-32 h-44 w-44 rounded-full bg-peach/40 blur-[60px] sm:h-[17rem] sm:w-[17rem]" />
        <div className="grain pointer-events-none absolute inset-0" />

        <div className="shell relative">
          <div className="grid items-center gap-8 sm:gap-10 lg:grid-cols-[1.03fr_0.97fr] lg:gap-x-14 lg:gap-y-7">
            {/* --- copy + action (first thing a phone shows) --- */}
            <div className="order-1 text-center lg:col-start-1 lg:row-start-1 lg:text-left">
              <Reveal>
                <span className="inline-flex items-center gap-2 rounded-full border border-lav-200 bg-white/75 py-1 pl-1 pr-3 text-micro font-semibold uppercase tracking-[0.12em] text-lav-700 backdrop-blur sm:text-[0.8125rem]">
                  <BrandMark size="xs" />
                  PryvaLogs · Nigerian digital services
                </span>
              </Reveal>

              <Reveal delay={70}>
                <h1 className="mt-5 text-[clamp(2rem,8.2vw,3.9rem)] font-medium leading-[1.04] tracking-[-0.035em] sm:mt-6">
                  <span className="hero-word" style={{ animationDelay: "60ms" }}>Numbers,</span>{" "}
                  <span className="hero-word" style={{ animationDelay: "140ms" }}>data</span>{" "}
                  <span className="hero-word" style={{ animationDelay: "220ms" }}>and</span>{" "}
                  <span className="hero-word" style={{ animationDelay: "300ms" }}>proxies</span>{" "}
                  <br className="hidden sm:block" />
                  <span className="hero-word hero-underline text-display italic text-lav-700" style={{ animationDelay: "420ms" }}>without the friction.</span>
                </h1>
              </Reveal>

              <Reveal delay={130}>
                <p className="mx-auto mt-4 max-w-xl text-[0.9375rem] leading-relaxed text-ink-2 sm:mt-6 sm:text-[1rem] lg:mx-0">
                  Virtual numbers for SMS verification, priced in Naira and provisioned the moment
                  you pay. Every order lands in one calm dashboard.
                </p>
              </Reveal>

              <Reveal delay={190}>
                <div className="mt-6 flex flex-col gap-2.5 sm:mt-7 sm:flex-row sm:items-center sm:justify-center lg:justify-start">
                  <Link
                    href="/signup"
                    className="btn btn-primary btn-shine w-full !py-4 !text-[0.9375rem] shadow-[0_10px_30px_-12px_rgba(109,74,255,0.6)] sm:w-auto sm:!px-6 sm:!py-3.5"
                    data-magnetic
                  >
                    Create your account
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/pricing"
                    className="btn btn-ghost btn-shine w-full !py-4 !text-[0.9375rem] sm:w-auto sm:!px-6 sm:!py-3.5"
                    data-magnetic
                  >
                    See the price list
                    <ArrowUpRight className="h-4 w-4" />
                  </Link>
                </div>
              </Reveal>
            </div>

            {/* --- visual: right of the copy on desktop, directly under the CTA on phones --- */}
            <Reveal delay={160} variant="scale" className="order-2 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <div data-tilt className="relative mx-auto w-full max-w-[21rem] sm:max-w-[26rem] lg:max-w-[30rem]">
                <div aria-hidden="true" className="hero-ring pointer-events-none absolute -inset-6 hidden rounded-full border border-dashed border-lav-300/60 sm:block" />
                <div className="absolute inset-x-5 top-6 bottom-20 rounded-[2.5rem] bg-gradient-to-br from-lav-300/60 via-white/30 to-peach/50 blur-sm" />

                <div className="tilt-inner hero-photo relative overflow-hidden rounded-[1.75rem] border border-white shadow-[var(--shadow-float)] sm:rounded-[2.1rem]">
                  <Image
                    src={PHOTOS.hero.url}
                    alt={PHOTOS.hero.alt}
                    width={900}
                    height={1100}
                    priority
                    sizes="(max-width: 640px) 88vw, (max-width: 1024px) 26rem, 30rem"
                    className="aspect-[4/4.3] w-full object-cover sm:aspect-[4/4.25] lg:aspect-[4/4.6]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent" />
                </div>
              </div>
            </Reveal>

            {/* --- proof: under the photo on phones, under the copy on desktop --- */}
            <div className="order-3 lg:col-start-1 lg:row-start-2">
              <Reveal delay={220}>
                <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-meta text-ink-2 sm:gap-x-5 sm:text-[0.8125rem] lg:justify-start">
                  {["Naira pricing", "Support for delivery issues", "Explore number plans"].map((item) => (
                    <li key={item} className="inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 shrink-0 text-lav-600" />
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-center text-meta text-ink-3 lg:text-left">
                  Catalog prices in Naira · check service availability
                </p>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- SERVICES ---------- */}
      <section id="services" className="py-16 sm:py-24">
        <div className="shell">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <Reveal>
                <span className="eyebrow">01 / What we do</span>
              </Reveal>
              <Reveal delay={60}>
                <h2 className="mt-4 text-[2rem] font-medium leading-[1.08] sm:text-[2.65rem]">
                  Every service.{" "}
                  <span className="text-display italic text-lav-700">One quiet dashboard.</span>
                </h2>
              </Reveal>
              <Reveal delay={120}>
                <p className="mt-4 max-w-lg text-[0.9375rem] leading-relaxed text-ink-2">
                  Browse the catalog in one dashboard, with your balance, orders and delivered codes in the same place.
                </p>
              </Reveal>
            </div>
            <Reveal delay={160}>
              <Link
                href="/pricing"
                className="tap-row inline-flex items-center gap-2 rounded-full border border-line bg-white/70 px-4 py-2.5 text-[0.8125rem] font-semibold text-ink transition-colors hover:border-lav-300"
              >
                Compare all pricing
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Reveal>
          </div>

          <div className="-mx-5 mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-3 sm:mx-0 sm:mt-10 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
            {services.map((service, index) => {
              const popular = plansFor(service.slug).find((plan) => plan.popular);
              const inDashboard = service.href.startsWith("/dashboard");
              return (
                <PublishedService key={service.slug} id={service.slug}><Reveal
                  delay={index * 50}
                  className="w-[84vw] max-w-[20rem] shrink-0 snap-center sm:w-auto sm:max-w-none"
                >
                  <VisitorLink
                    href={signedOutHref(service.href)}
                    signedInHref={service.href}
                    data-spotlight
                    className="group relative flex h-full flex-col overflow-hidden rounded-[1.5rem] border border-line bg-[#fffdfa] p-5 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1.5 hover:border-lav-200 hover:shadow-[var(--shadow-card)] sm:p-6"
                  >
                    <div className="relative flex items-start justify-between gap-4">
                      <span className="icon-pop inline-flex"><ServiceIcon service={service.slug} size="md" /></span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/80 px-2.5 py-1 text-micro font-medium text-ink-3">
                        <Sparkle className="h-2.5 w-2.5 text-lav-500" />
                        {service.eyebrow}
                      </span>
                    </div>

                    <div className="relative mt-4 flex-1">
                      <h3 className="text-[1.25rem] font-medium tracking-tight">{service.name}</h3>
                      <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-2">
                        {service.description}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {service.goodFor.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1.5 rounded-full bg-lav-50 px-2.5 py-1 text-micro font-medium text-lav-700"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="relative mt-5 flex items-end justify-between gap-3 border-t border-line/80 pt-4">
                      <div className="min-w-0">
                        <p className="text-meta text-ink-3">
                          {service.slug === "accounts" || service.slug === "esim" ? "See current listings"
                            : service.fromPrice === undefined ? <>
                            Free
                          </> : <>
                            Catalog from{" "}
                            <span className="text-[1rem] font-semibold text-ink">{formatNaira(service.fromPrice)}</span>{" "}
                            <span className="text-meta">{service.unit}</span>
                          </>}
                        </p>
                        {popular && !inDashboard && (
                          <p className="mt-1 flex items-center gap-1.5 text-meta text-ink-3">
                            {hasCountryFlag(popular.region) && (
                              <CountryFlag region={popular.region} size={14} decorative />
                            )}
                            Popular: {popular.planLabel} · {formatNaira(popular.price)}
                          </p>
                        )}
                        {inDashboard && (
                          <p className="mt-1 inline-flex items-center gap-1.5 text-micro font-medium text-ink-3">
                            <Lock className="h-3 w-3 text-lav-500" />
                            {service.slug === "data" ? "Data purchases not available yet" : (
                              <VisitorText signedOut="In your dashboard — sign in to check" signedIn="Open in your dashboard" />
                            )}
                          </p>
                        )}
                      </div>
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-white text-ink transition-all duration-300 group-hover:rotate-45 group-hover:border-lav-400 group-hover:bg-lav-500 group-hover:text-white">
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </div>
                  </VisitorLink>
                </Reveal></PublishedService>
              );
            })}
          </div>

        </div>
      </section>

      {/* ---------- ACCOUNTS MARKETPLACE ---------- */}
      <PublishedService id="accounts"><section id="accounts" className="pb-14 sm:pb-20">
        <div className="shell">
          <Reveal>
            <div className="relative overflow-hidden rounded-[1.75rem] border border-lav-200/70 bg-gradient-to-br from-lav-100/70 via-white to-cream px-5 py-8 sm:px-8 sm:py-10">
              <div className="aurora pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-lav-300/30 blur-3xl" />
              <div className="relative flex flex-col gap-7 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-xl">
                  <span className="eyebrow">02 / Accounts marketplace</span>
                  <h2 className="mt-4 text-[1.8rem] font-medium leading-[1.1] sm:text-[2.3rem]">
                    Aged Facebook, Instagram
                    <br className="hidden sm:block" /> and TikTok accounts.
                  </h2>
                  <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">
                    Browse listings priced in Naira. Stock and price are shown up front, and
                    delivery issues are reviewed by support.
                  </p>
                </div>

                <div data-spotlight className="float-a w-full max-w-sm rounded-2xl border border-line bg-white/85 p-5 shadow-[var(--shadow-card)] backdrop-blur">
                  <p className="text-micro font-semibold uppercase tracking-[0.14em] text-ink-3">
                    Social &amp; Digital Accounts
                  </p>
                  <p className="mt-1 text-[2rem] font-medium tracking-tight">
                    Browse listings
                  </p>
                  <p className="mt-1 text-meta text-ink-3">
                    Final price depends on the platform, age and follower count — always shown before
                    you confirm.
                  </p>
                  <Link href="/accounts" className="btn btn-primary btn-shine mt-4 w-full">
                    Browse social &amp; digital accounts
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section></PublishedService>

      {/* ---------- PLATFORM MARQUEE ---------- */}
      <section className="marquee-mask overflow-hidden border-y border-line/70 bg-white/40 py-5">
        <div className="flex w-max marquee-track items-center">
          {[0, 1].map((copy) => (
            <div
              key={copy}
              className="flex shrink-0 items-center gap-3 pr-3"
              aria-hidden={copy === 1 ? true : undefined}
            >
              {PLATFORM_SHOWCASE.map((platform) => (
                <span
                  key={`${copy}-${platform.brand}`}
                  className="inline-flex items-center gap-2 rounded-full border border-line bg-cream/80 py-1.5 pl-1.5 pr-3.5 text-meta font-medium text-ink-2 transition-all duration-300 hover:-translate-y-0.5 hover:border-lav-300 hover:bg-white hover:text-ink"
                >
                  <BrandIcon brand={platform.brand} size={20} variant="tile" decorative />
                  {platform.label}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* ---------- FEATURE BENTO ---------- */}
      <section className="py-16 sm:py-24">
        <div className="shell">
          <div className="max-w-2xl">
            <Reveal>
              <span className="eyebrow">03 / Why PryvaLogs</span>
            </Reveal>
            <Reveal delay={60}>
              <h2 className="mt-4 text-[2rem] font-medium leading-[1.08] sm:text-[2.65rem]">
                Built for how{" "}
                <br className="hidden sm:block" />
                <span className="text-display italic text-lav-700">Nigeria actually pays.</span>
              </h2>
            </Reveal>
            <Reveal delay={120}>
              <p className="mt-4 max-w-xl text-[0.9375rem] leading-relaxed text-ink-2">
                Most verification platforms assume you have a dollar card and endless patience.
                PryvaLogs is Naira-first from the first screen to the refund.
              </p>
            </Reveal>
          </div>

          <div className="mt-8 grid gap-3 sm:grid-cols-2 md:grid-cols-6 sm:gap-4">
            {features.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <Reveal key={feature.title} delay={index * 80} variant="scale" className={feature.span}>
                  <div
                    data-spotlight
                    className={`group relative h-full overflow-hidden rounded-2xl border p-5 transition-all duration-500 hover:-translate-y-1 hover:shadow-[var(--shadow-card)] ${
                      feature.tone === "lav"
                        ? "border-lav-200 bg-gradient-to-br from-lav-100 via-[#f6f0ff] to-white"
                        : feature.tone === "cream"
                          ? "border-line bg-cream-2/70"
                          : "border-line bg-white/70"
                    }`}
                  >
                    <span className="icon-pop grid h-9 w-9 place-items-center rounded-xl bg-white/80 text-lav-700 shadow-sm">
                      <Icon className="h-4 w-4" />
                    </span>
                    <h3 className="mt-4 text-[1rem] font-semibold">{feature.title}</h3>
                    <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">{feature.body}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ---------- DASHBOARD ---------- */}
      <section className="pb-16 sm:pb-24">
        <div className="shell">
          <div className="relative overflow-hidden rounded-[2.25rem] border border-lav-200/70 bg-gradient-to-br from-lav-100/80 via-cream to-cream-2 px-5 py-10 sm:px-10 sm:py-14">
            <div className="relative grid gap-9 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-12">
              <div>
                <Reveal>
                  <span className="eyebrow">04 / Your dashboard</span>
                </Reveal>
                <Reveal delay={60}>
                  <h2 className="mt-4 text-[2rem] font-medium leading-[1.08] sm:text-[2.55rem]">
                    Everything you bought,{" "}
                    <br className="hidden sm:block" />
                    <span className="text-display italic text-lav-700">still within reach.</span>
                  </h2>
                </Reveal>
                <Reveal delay={120}>
                  <p className="mt-4 max-w-xl text-[0.9375rem] leading-relaxed text-ink-2">
                    Your dashboard brings wallet transactions, order references and delivered codes together.
                  </p>
                </Reveal>
                <Reveal delay={180}>
                  <ul className="mt-6 grid gap-3 sm:grid-cols-2">
                    {[
                      "Live order details and expiry timers",
                      "Wallet top-ups and a full transaction ledger",
                      "Order references for support review",
                      "Order history you can copy from any device",
                    ].map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 rounded-xl border border-line/70 bg-white/60 px-3.5 py-3 text-[0.875rem] text-ink-2"
                      >
                        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-lav-700 shadow-sm">
                          <Check className="h-3 w-3" />
                        </span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </Reveal>
              </div>

              {/* Explain the workflow without inventing customer orders or codes. */}
              <Reveal delay={140} variant="right">
                <div className="mx-auto w-full max-w-sm">
                  <div data-spotlight className="float-b rounded-[1.5rem] border border-line bg-white p-5 shadow-[var(--shadow-card)]">
                    <p className="text-micro font-semibold uppercase tracking-[0.12em] text-lav-700">Your dashboard</p>
                    <h3 className="mt-2 text-[1.25rem] font-semibold text-ink">Keep track in one place</h3>
                    <div className="mt-4 space-y-3">
                      {[
                        { title: "Explore services", detail: "Check availability and pricing before you order.", icon: Sparkle },
                        { title: "Follow your orders", detail: "See your references and delivery status.", icon: Receipt },
                        { title: "Get help", detail: "Contact support when an order needs review.", icon: Shield },
                      ].map(({ title, detail, icon: Icon }) => (
                        <div key={title} className="flex items-start gap-3 rounded-xl border border-line bg-cream/60 p-3 transition-all duration-300 hover:translate-x-1 hover:border-lav-200 hover:bg-white">
                          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-lav-700" />
                          <div><p className="text-meta font-semibold text-ink">{title}</p><p className="mt-0.5 text-meta text-ink-3">{detail}</p></div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 flex items-start gap-3 rounded-2xl border border-line bg-white/85 p-3.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-lav-50 text-lav-700">
                      <Shield className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-meta font-semibold">Order support</p>
                      <p className="text-meta leading-relaxed text-ink-3">
                        If delivery is uncertain, contact support with your order reference.
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-start gap-3 rounded-2xl border border-line bg-white/85 p-3.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-lav-50 text-lav-700">
                      <Wallet className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-meta font-semibold">Wallet activity</p>
                      <p className="text-meta leading-relaxed text-ink-3">
                        Every top-up, purchase and refund lands in one ledger.
                      </p>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- HOW IT WORKS ---------- */}
      <section id="how-it-works" className="pb-16 sm:pb-24">
        <div className="shell">
          <div className="mx-auto max-w-2xl text-center">
            <Reveal>
              <span className="eyebrow">05 / How it works</span>
            </Reveal>
            <Reveal delay={60}>
              <h2 className="mt-4 text-[2rem] font-medium leading-[1.08] sm:text-[2.6rem]">
                Four steps.{" "}
                <span className="text-display italic text-lav-700">
                  Mostly waiting for the code.
                </span>
              </h2>
            </Reveal>
          </div>

          <Reveal className="relative mt-10">
          <div aria-hidden="true" className="step-line pointer-events-none absolute left-[12%] right-[12%] top-[2.6rem] hidden h-px bg-gradient-to-r from-lav-200 via-lav-400 to-peach lg:block" />
          <div className="relative grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <Reveal key={step.n} delay={index * 140} variant="blur">
                <div className="step-card relative h-full rounded-2xl border border-line bg-white p-5">
                  <span className="step-num text-display text-[2.4rem] leading-none text-lav-300">
                    {step.n}
                  </span>
                  <h3 className="mt-3 text-[1rem] font-semibold">{step.title}</h3>
                  <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">{step.body}</p>
                  {index < steps.length - 1 && (
                    <span className="absolute -right-2.5 top-1/2 hidden h-5 w-5 -translate-y-1/2 place-items-center rounded-full bg-white text-lav-500 shadow-sm lg:grid">
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </Reveal>
            ))}
          </div>
          </Reveal>
        </div>
      </section>

      {/* ---------- PRICING: what things actually cost today ---------- */}
      <section id="pricing" className="pb-16 sm:pb-24">
        <div className="shell">
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-xl">
              <Reveal>
                <span className="eyebrow">06 / Pricing</span>
              </Reveal>
              <Reveal delay={60}>
                <h2 className="mt-4 text-[2rem] font-medium leading-[1.08] sm:text-[2.6rem]">
                  Pay per purchase.{" "}
                  <span className="text-display italic text-lav-700">Nothing monthly.</span>
                </h2>
              </Reveal>
            </div>
            <Reveal delay={100}>
              <p className="max-w-sm text-[0.875rem] leading-relaxed text-ink-3">
                Catalog prices are quoted in Naira. Review provider payment terms and service availability before confirming.
              </p>
            </Reveal>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <Reveal delay={80} variant="left">
              <div data-spotlight className="flex h-full flex-col justify-between rounded-[1.75rem] border border-lav-300 bg-gradient-to-br from-lav-100 via-[#faf6ff] to-white p-6">
                <div>
                  <ul className="space-y-3">
                    {[
                      "Review prices before checkout",
                      "Wallet top-ups from ₦100",
                      "Support for delivery issues",
                      "Prices fixed in Naira at checkout",
                    ].map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-[0.875rem] leading-snug text-ink-2"
                      >
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lav-600" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 flex items-start gap-2 rounded-xl border border-line/70 bg-white/70 px-3 py-2.5 text-meta leading-relaxed text-ink-3">
                    <Receipt className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lav-600" />
                    Available services are priced inside your
                    dashboard, from the same wallet. Prices are fixed in Naira and shown before you
                    pay, and categories we cannot deliver reliably are marked unavailable rather than
                    sold.
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delay={120} variant="right">
              <div data-spotlight className="flex h-full flex-col justify-between rounded-[1.75rem] border border-line bg-white/70 p-6">
                <div>
                  <h3 className="text-[1.125rem] font-semibold text-ink">The full price list</h3>
                  <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-2">
                    Every plan in the catalog, in Naira, with whether it can be delivered today.
                  </p>
                  <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-3">
                    This page shows only what the catalog prices. Plans sold inside the dashboard
                    are quoted there, before you confirm.
                  </p>
                </div>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  <Link href="/pricing" className="btn btn-primary btn-shine w-full">
                    See the full price list
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link href="/status" className="btn w-full border border-line bg-white text-ink">
                    What works today
                  </Link>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      <HomeReviews />

      {/* ---------- FAQ ---------- */}
      <section id="faq" className="pb-16 sm:pb-24">
        <div className="shell grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
          <div className="lg:sticky lg:top-28">
            <Reveal>
              <span className="eyebrow">07 / Questions</span>
            </Reveal>
            <Reveal delay={60}>
              <h2 className="mt-4 text-[2rem] font-medium leading-[1.08] sm:text-[2.5rem]">
                The things people{" "}
                <br className="hidden sm:block" />
                <span className="text-display italic text-lav-700">ask us first.</span>
              </h2>
            </Reveal>
            <Reveal delay={120}>
              <p className="mt-4 max-w-sm text-[0.875rem] leading-relaxed text-ink-2">
                Still unsure? Contact support with your question or order reference.
              </p>
            </Reveal>
            <Reveal delay={160}>
              <Link href="/contact" className="btn btn-ghost mt-6">
                Contact support
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Reveal>
          </div>
          <Reveal delay={80}>
            <FaqAccordion items={faqs} />
          </Reveal>
        </div>
      </section>

      {/* ---------- CLOSING CTA ---------- */}
      <section id="final-cta" className="pb-10 sm:pb-16">
        <div className="shell">
          <Reveal variant="scale">
            <div className="relative overflow-hidden rounded-[2.25rem] bg-ink px-6 py-12 text-white sm:px-12 sm:py-16">
              <div className="cta-orb pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-lav-500/35 blur-[90px]" />
              <div className="pointer-events-none absolute -bottom-24 right-0 h-72 w-72 rounded-full bg-lav-400/25 blur-[90px]" />
              <div className="pointer-events-none absolute -right-10 -top-8 hidden opacity-[0.16] sm:block">
                <BrandMark size="xl" className="drop-shadow-[0_24px_60px_rgba(139,92,246,0.45)]" />
              </div>

              <div className="relative grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
                <div>
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 py-1 pl-1 pr-3 text-micro font-semibold uppercase tracking-[0.14em] text-white/80">
                    <BrandMark size="xs" />
                    Ready when you are
                  </span>
                  <h2 className="mt-5 max-w-lg text-[2rem] font-medium leading-[1.06] sm:text-[2.7rem]">
                    Your next verification{" "}
                    <br className="hidden sm:block" />
                    can take{" "}
                    <span className="text-display italic text-lav-200">two minutes.</span>
                  </h2>
                  <p className="mt-4 max-w-md text-[0.9375rem] leading-relaxed text-white/70">
                    Create an account to fund your wallet, order a number and keep every
                    delivered code in one place.
                  </p>
                  <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
                    <Link
                      href="/signup"
                      className="btn btn-shine bg-white !px-6 !py-3.5 text-ink hover:bg-lav-50"
                      data-magnetic
                    >
                      Create free account
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      href="/how-it-works"
                      className="btn border border-white/25 !px-6 !py-3.5 text-white hover:bg-white/10"
                    >
                      See how it works
                      <ArrowUpRight className="h-4 w-4" />
                    </Link>
                  </div>
                  <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-white/55">
                    <span className="inline-flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5" /> Secure checkout
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Naira only</span>
                    <span aria-hidden="true">·</span>
                    <Link
                      href="/refund-policy"
                      className="tap underline decoration-white/30 underline-offset-4 hover:text-white"
                    >
                      Refund policy
                    </Link>
                  </p>
                </div>

                <div className="grid gap-2.5">
                  {[
                    { label: "Number fulfillment", value: numberFulfilment },
                    { label: "Payments", value: "Bank transfer or card" },
                    { label: "Refunds", value: "Reviewed by support" },
                    { label: "Coverage", value: "Numbers, eSIM, proxies, accounts" },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 transition-colors duration-300 hover:border-white/25 hover:bg-white/10"
                    >
                      <span className="text-micro uppercase tracking-[0.12em] text-white/50">
                        {item.label}
                      </span>
                      <span className="text-right text-meta font-medium text-white/90">
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      <HomeMotion />
      <StickyMobileCta label="Explore the catalogue" targetId="final-cta" href="/signup" signedInHref="/dashboard" />
    </>
  );
}
