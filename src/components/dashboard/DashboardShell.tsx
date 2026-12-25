"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useBalanceMasked } from "./BalanceDisplay";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { CommandPaletteTrigger } from "@/components/command/CommandPaletteTrigger";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { DashboardMotion } from "@/components/dashboard/DashboardMotion";
import { NavIcon, type NavArt } from "@/components/dashboard/NavIcon";
import { BrandLockup } from "@/components/brand/BrandLockup";
import { Menu } from "@/components/icons";
import { formatNaira } from "@/lib/services/catalog";
import { EXPLORER_COUNTRIES } from "@/lib/content/explorer-countries";
import type { ExplorerCategory } from "@/lib/services/service-explorer";

const CommandPalette = dynamic(() => import("@/components/command/CommandPalette").then(module => module.CommandPalette));

/**
 * Sidebar entries are grouped by what the customer is trying to do — manage what
 * they already bought, buy something new, or change their account. The previous
 * flat list mixed /accounts (which leaves the dashboard for the marketing page)
 * with dashboard routes and hid Notifications, Security and Settings entirely.
 */
type NavItem = {
  href: string;
  label: string;
  nav: NavArt;
  /** Category links enter the country-first hub, rather than bypassing it. */
  category?: ExplorerCategory;
};

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Manage",
    items: [
      { href: "/dashboard", label: "Overview", nav: "overview" },
      { href: "/dashboard/orders", label: "Orders", nav: "orders" },
      { href: "/dashboard/wallet", label: "Wallet", nav: "wallet" },
      // Free, and the only thing on this list that is: one inbox a day, nothing
      // retained. It sits under Manage rather than Buy because no money moves.
      { href: "/dashboard/inbox", label: "Temporary email inbox", nav: "inbox" },
      // Inviting a friend is not a purchase and not a setting: it sits under
      // Manage because it is about the account, and it costs nothing to open.
      { href: "/dashboard/referrals", label: "Refer & earn", nav: "referrals" },
    ],
  },
  {
    label: "Buy",
    items: [
      { href: "/dashboard/services", label: "Marketplace", nav: "services" },
      { href: "/dashboard/services", label: "SMS OTP verification", nav: "app-verification", category: "verification" },
      { href: "/dashboard/accounts", label: "Social & Digital Accounts", nav: "accounts" },
      { href: "/dashboard/services", label: "Social media boosts", nav: "social-promotion", category: "social" },
      { href: "/dashboard/services", label: "Virtual numbers & rentals", nav: "numbers", category: "numbers" },
      { href: "/dashboard/services", label: "eSIM data plans", nav: "esim", category: "esim" },
      { href: "/dashboard/services", label: "Mobile data & airtime", nav: "data", category: "data" },
      { href: "/dashboard/services", label: "Digital subscriptions", nav: "subscriptions", category: "subscriptions" },
      { href: "/dashboard/services", label: "Game keys & credits", nav: "games", category: "games" },
      { href: "/dashboard/services", label: "Top-ups & Telegram Stars", nav: "topups", category: "topups" },
      { href: "/dashboard/services", label: "Gift cards & vouchers", nav: "gift-cards", category: "gift-cards" },
      { href: "/dashboard/services", label: "Prepaid cards", nav: "prepaid", category: "prepaid" },
      { href: "/dashboard/proxies", label: "Residential proxies", nav: "proxies" },
      { href: "/dashboard/bulk-orders", label: "Bulk Orders", nav: "bulk" },
      { href: "/dashboard/scheduled", label: "Scheduled", nav: "scheduled" },
    ],
  },
  {
    label: "You",
    items: [
      { href: "/dashboard/notifications", label: "Notifications", nav: "notifications" },
      // Delivered orders can be reviewed once, but the page had no entry point
      // anywhere in the app -- it was reachable only by typing the URL.
      { href: "/dashboard/reviews", label: "Reviews", nav: "reviews" },
      // Security is a section of Settings, not a destination of its own: one
      // account, one page that changes it. The old route redirects here.
      { href: "/dashboard/settings", label: "Settings", nav: "settings" },
      { href: "/dashboard/support", label: "Support", nav: "support" },
    ],
  },
];

/** The five things worth a thumb-reach on a phone. */
const mobileTabs: Array<{ href: string; label: string; nav: NavArt }> = [
  { href: "/dashboard", label: "Home", nav: "overview" },
  { href: "/dashboard/orders", label: "Orders", nav: "orders" },
  { href: "/dashboard/wallet", label: "Wallet", nav: "wallet" },
  { href: "/dashboard/services", label: "Marketplace", nav: "services" },
  { href: "/dashboard/support", label: "Support", nav: "support" },
];

function LogoutButton({ compact = false }: { compact?: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  async function signOut() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out failed");
      router.replace("/");
      router.refresh();
    } catch {
      setError("Could not sign out. Please try again.");
      setPending(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={signOut}
        disabled={pending}
        className={`flex items-center gap-2 rounded-xl px-3 py-2 text-meta font-medium text-ink-3 transition-colors hover:bg-white hover:text-ink disabled:opacity-60 ${
          compact ? "" : "w-full"
        }`}
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {error && <p role="alert" className="px-3 text-xs text-rose-700">{error}</p>}
    </div>
  );
}

function isRouteActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === href;
  if (href === "/dashboard/orders") return pathname.startsWith("/dashboard/orders");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardShell({
  children,
  user,
  hidden = [],
  unreadNotifications = 0,
  buildId,
}: {
  children: ReactNode;
  user: { name: string; email: string; walletBalance: number };
  hidden?: string[];
  unreadNotifications?: number;
  /** The server's build ID, passed as a prop so hydration sees the same value. */
  buildId: string;
}) {
  const pathname = usePathname();
  const maskBalance = useBalanceMasked();
  const searchParams = useSearchParams();
  const selectedCountry = EXPLORER_COUNTRIES.some((country) => country.code === searchParams.get("country")) ? searchParams.get("country") : null;
  const selectedCategory = searchParams.get("category");
  const [open, setOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const currentRoute = `${pathname}?${searchParams.toString()}`;
  const lastRoute = useRef(currentRoute);

  useEffect(() => {
    // The shell persists during client navigation, including browser back/forward.
    // A drawer or search overlay from the previous page must not block the next.
    if (lastRoute.current !== currentRoute) {
      lastRoute.current = currentRoute;
      setOpen(false);
      setCommandPaletteOpen(false);
    }
  }, [currentRoute]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    mobileMenuRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close menu"]')?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !mobileMenuRef.current) return;
      const focusable = Array.from(mobileMenuRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) {
        event.preventDefault();
        mobileMenuRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !mobileMenuRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !mobileMenuRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }
    function closeAtDesktopWidth() {
      if (window.matchMedia("(min-width: 1024px)").matches) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", closeAtDesktopWidth);
    closeAtDesktopWidth();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", closeAtDesktopWidth);
      document.body.style.overflow = previousOverflow;
      if (!window.matchMedia("(min-width: 1024px)").matches) previousFocus?.focus();
    };
  }, [open]);

  /*
   * No operator group here any more. `/dashboard` redirects administrators to the
   * console, so a link to it would only ever be seen by someone the link cannot
   * help -- and an "Administrator" badge on a wallet page invites exactly the
   * confusion the split removes.
   */
  const groups = navGroups.map(group => ({ ...group, items: group.items.flatMap((item): NavItem[] => {
    if (item.nav === "inbox" && hidden.includes("email")) return [];
    if (item.category === "topups" && hidden.includes("stars")) return [{ ...item, label: "Digital top-ups" }];
    return hidden.includes(item.category ?? item.nav) ? [] : [item];
  }) }));
  // Marketplace is the main entry point; direct service shortcuts remain one click away.
  const primaryBuyCount = 1;
  const isItemActive = (item: NavItem) => isRouteActive(pathname, item.href) &&
    (item.href !== "/dashboard/services" || (item.category ? item.category === selectedCategory : !selectedCategory));

  function renderNavItem(item: NavItem) {
    const active = isItemActive(item);
    const categoryParams = new URLSearchParams();
    if (selectedCountry) categoryParams.set("country", selectedCountry);
    if (item.category) categoryParams.set("category", item.category);
    const href = item.href === "/dashboard/services" && categoryParams.size > 0 ? `${item.href}?${categoryParams}` : item.href;
    const badge =
      item.href === "/dashboard/notifications" && unreadNotifications > 0
        ? unreadNotifications
        : null;
    return (
      <Link prefetch={false}
        key={`${item.href}:${item.category ?? "all"}`}
        href={href}
        aria-current={active ? "page" : undefined}
        onClick={() => setOpen(false)}
        className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[0.8125rem] font-medium transition-colors ${
          active ? "bg-lav-100/80 text-lav-800" : "text-ink-2 hover:bg-white hover:text-ink"
        }`}
      >
        <NavIcon name={item.nav} />
        {item.label}
        {badge ? (
          <span className="ml-auto rounded-full bg-lav-700 px-1.5 py-0.5 text-micro font-bold text-white">
            {badge}
          </span>
        ) : (
          active && <span className="dash-pop ml-auto h-1.5 w-1.5 rounded-full bg-lav-500" />
        )}
      </Link>
    );
  }

  const activeTab = mobileTabs.findIndex((tab) => isRouteActive(pathname, tab.href));

  const sidebar = (mobile: boolean) => (
    <div className="flex h-full flex-col">
      {mobile ? (
        <div className="flex items-center justify-between">
          <BrandLockup size="sm" prefetch={false} />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-white px-3 text-meta font-semibold text-ink"
            aria-label="Close menu"
          >
            Close
          </button>
        </div>
      ) : (
        <div className="mt-5">
          <BrandLockup size="sm" prefetch={false} />
        </div>
      )}

      {/*
        The balance card used to sit here, above the nav. It showed the same
        number as the chip in the top bar (every width, every page) and, on the
        wallet page, a third time inside that page's own hero — and it cost
        ~110px of a fixed-height column that already had to hold 27 links. The
        chip is the single source in the shell.
      */}
      <nav aria-label="Dashboard navigation" className="nav-scroll mt-5 grid min-h-0 flex-1 content-start gap-4 overflow-y-auto">
        {groups.map((group) => (
          <div key={group.label} className="grid gap-0.5">
            <p className="px-3 text-micro font-semibold uppercase tracking-[0.16em] text-ink-3">
              {group.label}
            </p>
            {(group.label === "Buy" ? group.items.slice(0, primaryBuyCount) : group.items).map(renderNavItem)}
            {group.label === "Buy" && (
              <details key={pathname + (selectedCategory ?? "")} open={group.items.slice(primaryBuyCount).some(isItemActive)} className="dash-more group/more">
                <summary className="cursor-pointer rounded-xl px-3 py-2 text-[0.8125rem] font-semibold text-lav-700 hover:bg-white focus-visible:outline-2 focus-visible:outline-lav-500">More services</summary>
                <div className="grid gap-0.5">{group.items.slice(primaryBuyCount).map(renderNavItem)}</div>
              </details>
            )}
          </div>
        ))}
      </nav>

      <div className="mt-auto border-t border-line pt-4">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0">
            <p className="truncate text-[0.8125rem] font-semibold text-ink">{user.name}</p>
            <p className="truncate text-micro text-ink-3">{user.email}</p>
          </div>
        </div>
        <div className="mt-2.5">
          <LogoutButton />
        </div>
      </div>
    </div>
  );

  return (
    <div className="dash-shell relative min-h-screen bg-cream">
      <DashboardMotion />
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-clip">
        <div className="absolute left-1/3 top-[-14rem] h-[30rem] w-[40rem] rounded-full bg-lav-200/25 blur-[130px]" />
      </div>

      <div className="shell flex min-h-screen gap-6 py-4 lg:py-5">
        <aside className="sticky top-5 hidden h-[calc(100vh-2.5rem)] w-[248px] shrink-0 rounded-[1.5rem] border border-line bg-[#fffdfa]/90 p-4 backdrop-blur lg:block">
          {sidebar(false)}
        </aside>

        <div className="min-w-0 flex-1">
          {/* Match the public mobile header: brand on the left, compact actions
              on the right. Wallet and services remain in the bottom navigation. */}
          <div data-dashboard-header className="relative z-[55] mb-4 flex min-h-[66px] items-center justify-between gap-2 lg:mb-5 lg:min-h-0 lg:rounded-[1.25rem] lg:border lg:border-line lg:bg-[#fffdfa]/80 lg:px-5 lg:py-3 lg:backdrop-blur">
            <div className="lg:hidden">
              <BrandLockup size="sm" prefetch={false} />
            </div>
            <div className="hidden min-w-0 lg:block">
              <p className="text-micro uppercase tracking-[0.16em] text-ink-3">Dashboard</p>
              <p className="truncate text-[0.875rem] font-semibold leading-tight text-ink">
                Hello, {user.name.split(" ")[0]}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
              <CommandPaletteTrigger onClick={() => setCommandPaletteOpen(true)} />
              <Link prefetch={false}
                href="/dashboard/wallet"
                aria-label={maskBalance ? "Open wallet" : `Wallet balance ${formatNaira(user.walletBalance)} — open wallet`}
                className="hidden items-center gap-1.5 rounded-full border border-lav-200 bg-lav-50 px-3 py-1.5 text-meta font-semibold text-lav-800 transition-colors hover:border-lav-300 hover:bg-lav-100 lg:inline-flex"
              >
                {maskBalance ? "••••••" : formatNaira(user.walletBalance)}
              </Link>
              <NotificationBell initialUnread={unreadNotifications} textOnly compactOnMobile alignToHeader viewAllHref="/dashboard/notifications" />
              <Link prefetch={false}
                href="/dashboard/services"
                aria-label="Open marketplace"
                className="btn btn-primary btn-shine hidden h-9 shrink-0 !px-3.5 !py-0 !text-[0.8125rem] lg:inline-flex"
              >
                <span className="whitespace-nowrap">Marketplace</span>
              </Link>
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-white/70 text-ink lg:hidden"
                aria-label="Open menu"
                aria-expanded={open}
                aria-controls={open ? "dashboard-mobile-menu" : undefined}
              >
                <Menu className="h-5 w-5" />
              </button>
            </div>
          </div>

          <main className="pb-24 lg:pb-10">{children}</main>

          {process.env.NODE_ENV !== "production" && (
            /* In development only. If a page looks unchanged after a deploy,
               this line is the fastest way to tell a stale tab from a real bug:
               compare it with /api/version. */
            <p className="pb-6 text-center text-micro text-ink-3">
              build <span data-testid="build-id">{buildId}</span>
            </p>
          )}
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div
            aria-hidden="true"
            className="dash-fade absolute inset-0 bg-ink/30 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <div
            id="dashboard-mobile-menu"
            ref={mobileMenuRef}
            role="dialog"
            aria-modal="true"
            aria-label="Dashboard menu"
            tabIndex={-1}
            className="dash-drawer absolute inset-y-0 left-0 w-[86%] max-w-[300px] overflow-y-auto rounded-r-[1.5rem] border-r border-line bg-[#fffdfa] p-4 shadow-[var(--shadow-float)]"
          >
            {sidebar(true)}
          </div>
        </div>
      )}

      {/* Thumb-reach navigation. The old mobile top bar squeezed five controls
          into 390px and left nothing reachable one-handed. */}
      <nav
        aria-label="Dashboard sections"
        data-dashboard-bottom-nav
        className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-[#fffdfa]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div className="relative mx-auto flex max-w-md items-stretch justify-between px-1.5">
          {/* One pill glides between the five equal tabs. */}
          <span
            aria-hidden="true"
            className="dash-tab-pill pointer-events-none absolute left-1.5 top-2 grid place-items-center"
            style={{ transform: `translateX(${Math.max(0, activeTab) * 100}%)`, opacity: activeTab < 0 ? 0 : 1 }}
          >
            <span className="h-7 w-9 rounded-full bg-lav-100" />
          </span>
          {mobileTabs.map((tab) => {
            const active = isRouteActive(pathname, tab.href);
            return (
              <Link prefetch={false}
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-micro font-semibold transition-colors ${
                  active ? "text-lav-700" : "text-ink-3 hover:text-ink"
                }`}
              >
                <span
                  className="relative grid h-7 w-9 place-items-center rounded-full"
                >
                  <NavIcon name={tab.nav} size="sm" />
                </span>
                {tab.label}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mounted only while open so each ⌘K starts from an empty query. */}
      {commandPaletteOpen ? (
        <CommandPalette hidden={hidden} isOpen onClose={() => setCommandPaletteOpen(false)} />
      ) : null}
    </div>
  );
}
