import { AutomaticRefund } from "@/components/dashboard/AutomaticRefund";
import { isUndeliveredSingleNumber } from "@/lib/services/refund-policy";
import { BrandIcon } from "@/components/BrandIcon";
import { Search, Sparkle } from "@/components/icons";
import { ServiceGlyph } from "@/components/ServiceGlyph";
import { storefrontHidden } from "@/lib/services/storefront";
import { applySalesControls } from "@/lib/services/sales-controls";
import { SavedServices } from "@/components/dashboard/SavedServices";
import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, walletTransactions } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { formatNaira } from "@/lib/services/catalog";

import { LiveCodeCard, type LiveCode } from "@/components/dashboard/LiveCodeCard";
import { BalanceHero } from "@/components/dashboard/BalanceHero";
import { LoyaltyProgress } from "@/components/dashboard/LoyaltyProgress";
import { RecentActivityFeed } from "@/components/dashboard/RecentActivityFeed";
import { readLoyaltyProgress } from "@/lib/services/loyalty/progress";
import { logger } from "@/lib/platform/logger";
import { readServiceReadiness } from "@/lib/services/service-readiness";
import { orderByReadiness, SERVICE_STATE_LABEL } from "@/lib/services/service-states";
import { countActiveRentedNumbers } from "@/lib/services/numbers/active-rentals";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";
import { CODE_TRIM_WHITESPACE, hasLiveOrderCode } from "@/lib/services/order-history";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const quickBuys = [
  { label: "SMS OTP verification", note: "One-time SMS for a selected app", href: "/dashboard/services?country=ng&category=verification", category: "verification" },
  { label: "Virtual numbers & rentals", note: "App-specific & general plans", href: "/dashboard/services?country=ng&category=numbers", category: "numbers" },
  { label: "Social media boosts", note: "Followers, likes & views", href: "/dashboard/services?country=ng&category=social", category: "social" },
  { label: "eSIM data plans", note: "Travel data plans", href: "/dashboard/services?country=ng&category=esim", category: "esim" },
  { label: "Residential proxies", note: "Clean rotating IP pools", href: "/dashboard/services?country=ng&category=proxies", category: "proxies" },
  { label: "Social & Digital Accounts", note: "Social media, email & aged listings", href: "/dashboard/accounts", category: "accounts" },
  { label: "Game keys & credits", note: "Games, keys & credits", href: "/dashboard/services?category=games", category: "games" },
  { label: "Top-ups & Telegram Stars", note: "Game & account credits", href: "/dashboard/services?category=topups", category: "topups" },
  { label: "Gift cards & vouchers", note: "Vouchers & app stores", href: "/dashboard/services?category=gift-cards", category: "gift-cards" },
  { label: "Digital subscriptions", note: "Entertainment & tools", href: "/dashboard/services?category=subscriptions", category: "subscriptions" },
  { label: "Prepaid cards", note: "Prepaid products & cards", href: "/dashboard/services?category=prepaid", category: "prepaid" },
  { label: "Mobile data & airtime", note: "MTN, Airtel, Glo & 9mobile", href: "/dashboard/services?category=data", category: "data" },
  { label: "Temporary email inbox", note: "Free disposable email", href: "/dashboard/inbox", category: "email" },
  { label: "Bulk orders", note: "Order multiple numbers", href: "/dashboard/bulk-orders", category: "tools" },
] as const;

function firstName(name: string | null | undefined) {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first || "there";
}

export default async function DashboardOverviewPage() {
  const user = await requireUser("/dashboard");

  // The tiles lead with what can actually be done on this deployment. States
  // come from the same configuration the checkout reads, so a tile cannot
  // promise more than the page behind it will honour.
  const readiness = new Map((await applySalesControls(readServiceReadiness())).map((entry) => [entry.id, entry]));
  const accountReadiness = readiness.get("accounts");
  const accountState = accountReadiness?.state ?? "unavailable";
  const otpShortcut = quickBuys.find((item) => item.category === "verification")!;
  const accountShortcut = quickBuys.find((item) => item.category === "accounts")!;
  const hidden = await storefrontHidden();
  const serviceTiles = orderByReadiness(
    quickBuys.filter((item) => item.category !== "accounts" && !hidden.includes(item.category === "tools" ? "bulk" : item.category) && item.category !== "verification").map((item) => ({
      ...item,
      ...(item.category === "topups" && hidden.includes("stars") ? { label: "Digital top-ups" } : {}),
      state: readiness.get(item.category)?.state ?? ("unavailable" as const),
    })),
  ).sort((a, b) => Number(b.category === "social") - Number(a.category === "social"));

  function renderServiceTile(item: (typeof serviceTiles)[number]) {
    return (
      <Link prefetch={false}
        key={item.label}
        href={item.href}
        className="group flex min-w-0 items-start rounded-xl border border-line bg-white p-3 text-left transition-all hover:border-lav-300 hover:shadow-xs"
      >
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="block min-w-0 text-[0.8125rem] font-semibold leading-tight text-ink group-hover:text-lav-700 sm:text-[0.8125rem]">{item.label}</span>
          </span>
          <span className="hidden truncate text-micro text-ink-3 sm:block">{item.note}</span>
          {item.state !== "buy" && <span className="mt-1 block break-words text-micro font-medium leading-snug text-ink-2">{SERVICE_STATE_LABEL[item.state]}</span>}
        </span>

      </Link>
    );
  }

  // One server timestamp keeps the rental count and the first countdown render
  // consistent. The countdown takes over with the browser clock after hydration.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();

  const liveCriteria = and(
    eq(orders.userId, user.id),
    inArray(orders.service, ["numbers", "email-otp"]),
    inArray(orders.status, ["active", "delivered"]),
    gt(orders.expiresAt, new Date(now)),
    isNull(orders.refundedAt),
  );
  const liveFields = {
    id: orders.id, productName: orders.productName, planLabel: orders.planLabel,
    region: orders.region, amount: orders.amount,
    otpCode: orders.otpCode, expiresAt: orders.expiresAt, createdAt: orders.createdAt,
    status: orders.status, refundedAt: orders.refundedAt,
  };
  // The preview adapter cannot evaluate translate; its process-local data is
  // small, so use the JS predicate there. Real databases filter before limiting,
  // using JavaScript's exact trim whitespace set, so blank codes cannot hide
  // older eligible ones (including when the blank is Unicode whitespace).
  const liveQuery = isPreviewDatabase()
    ? db.select(liveFields).from(orders).where(liveCriteria).orderBy(desc(orders.createdAt), desc(orders.id))
    : db.select(liveFields).from(orders)
      .where(and(liveCriteria, sql`translate(${orders.otpCode}, ${CODE_TRIM_WHITESPACE}, '') <> ''`))
      .orderBy(desc(orders.createdAt), desc(orders.id)).limit(2);

  const [recentOrders, recentTx, liveRows, [orderCount], activeNumbers, loyalty, current] =
    await Promise.all([
      db
        .select({ id: orders.id, productName: orders.productName, planLabel: orders.planLabel,
          reference: orders.reference, amount: orders.amount, status: orders.status, createdAt: orders.createdAt,
          service: orders.service, refundedAt: orders.refundedAt, duration: orders.duration,
          expiresAt: orders.expiresAt, otpCode: orders.otpCode })
        .from(orders)
        .where(eq(orders.userId, user.id))
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(8),
      db
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.userId, user.id))
        .orderBy(desc(walletTransactions.createdAt), desc(walletTransactions.id))
        .limit(8),
      liveQuery,
      db.select({ value: count() }).from(orders).where(eq(orders.userId, user.id)),
      countActiveRentedNumbers(user.id, new Date(now)),
      readLoyaltyProgress(user.id, new Date(now)).catch(() => {
        logger.warn("Loyalty progress could not be read");
        return null;
      }),
      db.select({ ...liveFields, duration: orders.duration, service: orders.service, quantity: orders.quantity }).from(orders)
        .where(and(eq(orders.userId, user.id), isNull(orders.refundedAt), or(
          inArray(orders.status, ["pending", "processing", "review", "preparing"]),
          and(eq(orders.status, "active"), or(gt(orders.expiresAt, new Date(now)), isNull(orders.expiresAt))),
        ))).orderBy(desc(orders.createdAt), desc(orders.id)).limit(6),
    ]);

  // Aggregates, never a slice: headline numbers must describe the whole account.
  const totalOrders = Number(orderCount?.value ?? 0);
  // Refund eligibility is determined by isUndeliveredSingleNumber.
  // Catch recent timeouts missed while the customer was away. Keep the
  // remaining per-user request budget available for live activations.
  const missed = recentOrders.filter(order => !order.refundedAt &&
    ["active", "expired"].includes(order.status) && order.expiresAt &&
    order.expiresAt.getTime() <= now && !order.otpCode && isUndeliveredSingleNumber({ ...order, otpCode: null })).slice(0, 2);
  const received = liveRows.filter(order => hasLiveOrderCode(order, now)).slice(0, 2);
  const waiting = current.filter(order => order.status === "active" && order.service === "numbers" &&
    order.expiresAt && order.expiresAt.getTime() > now && !order.otpCode?.trim()).slice(0, 2);
  const liveCodes: LiveCode[] = [...received, ...waiting]
    .map((order) => ({
      id: order.id,
      productName: order.productName,
      planLabel: order.planLabel,
      region: order.region ?? "",
      amount: order.amount,
      hasCode: !!order.otpCode?.trim(),
      autoRefund: waiting.some(row => row.id === order.id && isUndeliveredSingleNumber(row)),
      expiresAt: order.expiresAt ? new Date(order.expiresAt).toISOString() : null,
      createdAt: new Date(order.createdAt).toISOString(),
    }));

  const safeOrders = recentOrders.map((o) => ({
    id: o.id,
    productName: o.productName,
    planLabel: o.planLabel,
    reference: o.reference,
    amount: o.amount,
    status: o.status,
    createdAt: o.createdAt instanceof Date ? o.createdAt.toISOString() : String(o.createdAt),
    service: o.service,
    refundedAt: o.refundedAt instanceof Date ? o.refundedAt.toISOString() : o.refundedAt ? String(o.refundedAt) : null,
    duration: o.duration,
    expiresAt: o.expiresAt instanceof Date ? o.expiresAt.toISOString() : o.expiresAt ? String(o.expiresAt) : null,
    hasOtp: Boolean(o.otpCode),
  }));

  const safeTx = recentTx.map((t) => ({
    id: t.id,
    userId: t.userId,
    orderId: t.orderId,
    type: t.type,
    amount: t.amount,
    balanceAfter: t.balanceAfter,
    description: t.description,
    reference: t.reference,
    createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
  }));

  // min-w-0 plus minmax(0,…) tracks: an implicit auto grid track is sized to its
  // items' min-content, and an unbroken order reference is long enough to push
  // the whole overview past a 375px viewport once an order exists.
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {/* 1 — money first, with the two actions attached to it */}
      <BalanceHero
        name={firstName(user.name)}
        balance={user.walletBalance}
        activeNumbers={activeNumbers}
      />

      {missed.map(order => (
        <section key={order.id} className="rounded-xl border border-line bg-white p-4">
          <Link href={`/dashboard/orders/${order.id}`} className="text-sm font-semibold text-lav-700">
            {order.productName} · {order.reference} →
          </Link>
          <AutomaticRefund orderId={order.id} amount={order.amount} due />
        </section>
      ))}

      {(current.length > 0 || liveCodes.length > 0) && <section aria-label="Active orders" className="grid min-w-0 gap-3">
        <div className="flex flex-wrap justify-between gap-2"><h2 className="text-base sm:text-lg font-semibold">Active orders</h2>
          {activeNumbers > 0 && <Link prefetch={false} href="/dashboard/orders/rentals" className="text-meta font-semibold text-lav-700">Manage rentals</Link>}
        </div>
        {liveCodes.length > 0 && <LiveCodeCard codes={liveCodes} initialNow={now} />}
        {current.filter(order => !liveCodes.some(code => code.id === order.id)).map(order => {
          const proxy = order.service === "proxies" && order.status === "active";
          const path = `/dashboard/orders/${order.id}`;
          return <article key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4">
            <div className="min-w-0 break-words">
              <h3 className="font-semibold">{order.productName}</h3>
              <p className="text-meta text-ink-2">{order.status === "review" ? (order.service === "numbers" ? "Awaiting confirmation" : "Under review") : proxy ? "Check slot availability" : order.status} · {formatNaira(order.amount)}</p>
              {order.service === "social" && order.quantity && <p className="text-meta">{order.quantity.toLocaleString("en-NG")} units ordered</p>}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-meta font-semibold text-lav-700">
              <Link prefetch={false} href={proxy ? "/dashboard/proxies#slots" : path}>{proxy ? "Manage slots" : order.service === "social" ? "Check progress" : "Open order"}</Link>
              <Link prefetch={false} href={`${path}#order-help`}>Get help</Link>
            </div>
          </article>;
        })}
      </section>}


      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <section aria-labelledby="select-service-title" className="rounded-[1.75rem] border border-lav-200/80 dark:border-line bg-gradient-to-b from-white via-[#fffdfa] to-lav-50/20 dark:from-[#140f22] dark:via-[#140f22] dark:to-lav-950/20 p-4 shadow-[0_4px_24px_-6px_rgba(79,59,131,0.06)] sm:p-5 lg:order-2">
          <h2 id="select-service-title" className="sr-only">Select a service</h2>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[0.9375rem] sm:text-base font-bold text-ink">Quick actions</h3>
              <p className="mt-0.5 text-meta text-ink-3">Check listings for live stock.</p>
            </div>
            <Link prefetch={false}
              href="/dashboard/services"
              className="tap inline-flex shrink-0 items-center gap-1 text-meta font-bold text-lav-700 hover:text-lav-800"
            >
               Marketplace →
            </Link>
          </div>
          {!hidden.includes("verification") && <Link prefetch={false}
            href={otpShortcut.href}
            className="group mt-3 flex min-h-[76px] min-w-0 items-center gap-3 rounded-2xl border border-lav-200/80 dark:border-line bg-gradient-to-br from-lav-50 to-white dark:from-lav-900/30 dark:to-lav-950/20 p-3.5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-lav-400 hover:shadow-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-lav-500"
          >
            <ServiceGlyph service="app-verification" size="sm" decorative />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[0.8125rem] sm:text-sm font-bold leading-snug text-ink group-hover:text-lav-700">{otpShortcut.label}</span>
              <span className="mt-0.5 block text-micro leading-snug text-ink-3">Get a one-time code to verify your account.</span>
              {readiness.get("verification")?.state !== "buy" && <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-cream dark:bg-lav-100/30 px-2 py-0.5 text-micro font-semibold text-ink-2">
                {SERVICE_STATE_LABEL[readiness.get("verification")?.state ?? "unavailable"]}
              </span>}
            </span>

          </Link>}
          {!hidden.includes("accounts") && <Link prefetch={false}
            href={accountShortcut.href}
            className="group mt-3 flex min-h-[76px] min-w-0 items-center gap-3 rounded-2xl border border-lav-200/80 dark:border-line bg-white dark:bg-[#181228] p-3.5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-lav-400 hover:shadow-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-lav-500"
          >
            <ServiceGlyph service="accounts" size="sm" decorative />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[0.8125rem] sm:text-sm font-bold leading-snug text-ink group-hover:text-lav-700">{accountShortcut.label}</span>
              <span className="mt-0.5 block text-micro leading-snug text-ink-3">Buy social or email accounts · separate from the free inbox</span>
              {accountState !== "buy" && <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-cream dark:bg-lav-100/30 px-2 py-0.5 text-micro font-semibold text-ink-2">
                {SERVICE_STATE_LABEL[accountState]}
              </span>}
            </span>

          </Link>}
          {!hidden.includes("verification") && <form action="/dashboard/services" role="search" aria-label="Find an OTP app" className="mt-4">
            <input type="hidden" name="category" value="verification" />
            <div className="flex items-center rounded-2xl border border-lav-200/90 dark:border-line bg-white dark:bg-[#181228] pl-3.5 shadow-xs transition-all focus-within:border-lav-400 focus-within:ring-4 focus-within:ring-lav-200/50">
              <input type="search" name="app" maxLength={128} aria-label="Search OTP apps" placeholder="Search OTP apps" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[0.8125rem] sm:placeholder:text-sm" />
              <button aria-label="Search" className="grid size-11 place-items-center rounded-xl text-lav-700 hover:bg-lav-50 dark:hover:bg-lav-800/30"><Search width={18} height={18} aria-hidden="true" /></button>
            </div>
            <div className="mt-2.5 grid grid-cols-4 gap-1.5">
              {([['WhatsApp', 'whatsapp'], ['Facebook', 'facebook'], ['Telegram', 'telegram'], ['Gmail', 'gmail']] as const).map(([name, brand]) => (
                <Link prefetch={false} key={brand} aria-label={`Find ${name} OTP`} href={`/dashboard/services?category=verification&app=${name}`}
                  className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border border-lav-100/60 dark:border-line bg-white/80 dark:bg-lav-800/20 py-2 text-xs font-semibold text-ink-2 dark:text-ink shadow-xs transition-all hover:border-lav-300 hover:bg-lav-50 dark:hover:bg-lav-800/40">
                  <BrandIcon brand={brand} size={26} decorative /><span className="max-[360px]:sr-only">{name}</span>
                </Link>
              ))}
            </div>
          </form>}
          <SavedServices hidden={hidden} key={user.id} userId={user.id} />
          <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-2.5 lg:grid-cols-1">
            {serviceTiles.map(renderServiceTile)}
          </div>
        </section>
        <div className="min-w-0 lg:order-1">
          <RecentActivityFeed orders={safeOrders} transactions={safeTx} />
        </div>

      </div>

      <LoyaltyProgress progress={loyalty} />

      {/* Support & quick assistance */}
      <section className="grid gap-3.5 rounded-[1.75rem] border border-lav-200/80 dark:border-line bg-gradient-to-br from-lav-50/60 via-white to-cream/40 dark:from-[#140f22] dark:via-[#140f22] dark:to-lav-950/20 p-5 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[0.9375rem] sm:text-base font-bold text-ink">Need help with an order or transaction?</h2>
            <p className="mt-0.5 text-meta text-ink-2">
              If an activation code doesn&apos;t arrive or a transaction needs review, our support team is available 24/7.
            </p>
          </div>
          <Link
            prefetch={false}
            href="/dashboard/support"
            className="tap inline-flex items-center gap-1.5 rounded-xl bg-lav-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition-all hover:bg-lav-800"
          >
            Message support →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <Link
            prefetch={false}
            href="/dashboard/orders"
            className="flex items-center justify-between rounded-xl border border-lav-100 dark:border-line bg-white/90 dark:bg-[#181228] p-3 text-meta font-semibold text-ink-2 dark:text-ink shadow-xs transition-all hover:border-lav-300 hover:text-lav-700 dark:hover:text-lav-300"
          >
            <span>Find an order code</span>
            <span aria-hidden="true" className="text-lav-700">→</span>
          </Link>
          <Link
            prefetch={false}
            href="/dashboard/wallet"
            className="flex items-center justify-between rounded-xl border border-lav-100 dark:border-line bg-white/90 dark:bg-[#181228] p-3 text-meta font-semibold text-ink-2 dark:text-ink shadow-xs transition-all hover:border-lav-300 hover:text-lav-700 dark:hover:text-lav-300"
          >
            <span>View wallet statement</span>
            <span aria-hidden="true" className="text-lav-700">→</span>
          </Link>
          <Link
            prefetch={false}
            href="/dashboard/support"
            className="flex items-center justify-between rounded-xl border border-lav-100 dark:border-line bg-white/90 dark:bg-[#181228] p-3 text-meta font-semibold text-ink-2 dark:text-ink shadow-xs transition-all hover:border-lav-300 hover:text-lav-700 dark:hover:text-lav-300"
          >
            <span>Open a support ticket</span>
            <span aria-hidden="true" className="text-lav-700">→</span>
          </Link>
        </div>
      </section>

      {/* Feedback & Service Improvement Prompt */}
      <section className="rounded-[1.75rem] border border-lav-200/80 dark:border-line bg-white/80 dark:bg-[#140f22] p-5 sm:p-6 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <div className="flex items-center gap-1.5 text-lav-700 dark:text-lav-300">
            <Sparkle className="h-4 w-4" />
            <span className="text-micro font-bold uppercase tracking-wider">Help us improve</span>
          </div>
          <h2 className="mt-1 text-[0.9375rem] sm:text-base font-bold text-ink">Have an idea on how we can improve our service?</h2>
          <p className="mt-0.5 text-meta text-ink-2">
            Tell us what new accounts, services or features you&apos;d like to see, or how we can make PryvaLogs faster and better for you.
          </p>
        </div>
        <Link
          prefetch={false}
          href="/dashboard/feedback"
          className="tap inline-flex items-center gap-1.5 rounded-xl border border-lav-300 dark:border-lav-500/40 bg-lav-50/80 dark:bg-lav-950/60 px-4 py-2 text-xs font-bold text-lav-800 dark:text-lav-200 shadow-xs transition-all hover:bg-lav-100 dark:hover:bg-lav-900/80"
        >
          Suggest an improvement →
        </Link>
      </section>

      <p className="text-center text-meta text-ink-3">
        {totalOrders} order{totalOrders === 1 ? "" : "s"} with Pryva
      </p>
    </div>
  );
}
