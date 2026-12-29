import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Shield } from "@/components/icons";
import { paystackKeyUsable } from "@/lib/payments/paystack-policy";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { isInboxConfigured } from "@/lib/services/email-otp/disposable-inbox";
import { readServiceReadiness } from "@/lib/services/service-readiness";
import { applySalesControls } from "@/lib/services/sales-controls";
import type { ServiceState } from "@/lib/services/service-states";

export const metadata: Metadata = {
  title: "Service status",
  description: "Check which PryvaLogs services are open for orders.",
};
export const dynamic = "force-dynamic";

type Row = { name: string; detail: string; state: ServiceState; href?: string };
const statusLabels: Record<ServiceState, string> = {
  buy: "Open for orders", free: "Available", paused: "Ordering paused", preview: "Catalogue only",
  unavailable: "Not available yet", demo: "Preview only",
};

export default async function StatusPage() {
  const entries = await applySalesControls(readServiceReadiness());
  const entry = (id: string, name: string, href: string): Row => {
    const item = entries.find((value) => value.id === id);
    return { name, href, state: item?.state ?? "unavailable", detail: item?.detail ?? "Availability could not be confirmed." };
  };
  const unavailable = financialActionsUnavailable();
  const walletConfigured = !unavailable && paystackKeyUsable(process.env.PAYSTACK_SECRET_KEY);
  const emailConfigured = !unavailable && isInboxConfigured();
  const rows: Row[] = [
    entry("verification", "SMS verification", "/virtual-numbers"),
    entry("social", "Social media promotion", "/dashboard/services?category=social"),
    entry("accounts", "Digital accounts", "/accounts"),
    entry("numbers", "Virtual numbers & rentals", "/virtual-numbers"),
    entry("esim", "Travel eSIM", "/esim"),
    entry("proxies", "Residential proxies", "/proxies"),
    { name: "Temporary email", href: "/email-otp", state: unavailable ? "demo" : emailConfigured ? "free" : "unavailable", detail: emailConfigured ? "Create a free inbox from your dashboard. Message delivery can vary." : "New inboxes cannot be created right now. Inboxes you already have may still work." },
    { name: "Wallet payments & withdrawals", href: "/dashboard/wallet", state: unavailable ? "demo" : walletConfigured ? "buy" : "unavailable", detail: walletConfigured ? "Top-ups and withdrawals are open. Each one is confirmed individually; this is not a bank health check." : "Top-ups and withdrawals are not available right now." },
  ];
  return (
    <div className="min-h-screen bg-[#f8f7f4] pb-20 pt-12 sm:pt-20">
      <div className="shell max-w-5xl">
        <div className="mb-9 flex items-center gap-2 text-micro font-bold uppercase tracking-[0.18em] text-ink-3">
          <Link href="/" className="tap hover:text-ink">PryvaLogs</Link><span aria-hidden="true">/</span><span className="text-ink">Service status</span>
        </div>
        <div className="grid gap-7 md:grid-cols-[1fr_280px] md:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#ded9ed] bg-white px-3 py-1.5 text-xs font-semibold text-[#655588]">
              <span className="h-2 w-2 rounded-full bg-[#8873bd]" /> SERVICE AVAILABILITY
            </span>
            <h1 className="mt-5 text-[2.3rem] font-semibold leading-[1.08] tracking-[-0.045em] text-ink sm:text-5xl">A clearer view of<br className="hidden sm:block" /> your services.</h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-ink-2 sm:text-base">See which services are open for orders and where to go if you need help with an order.</p>
          </div>
          <div className="rounded-2xl border border-[#e5e0ef] dark:border-line bg-[#f1edf8] dark:bg-[#181228] p-5 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#443663] dark:text-lav-300"><Shield className="h-4 w-4" /> About this page</div>
            <p className="mt-2 text-xs leading-5 text-[#655b75] dark:text-ink-2">This page shows what is open for orders. Live uptime, incidents and stock levels are not monitored here.</p>
          </div>
        </div>

        <section className="mt-10 overflow-hidden rounded-2xl border border-[#e8e5e0] dark:border-line bg-white dark:bg-[#140f22] shadow-[0_8px_35px_rgba(35,27,47,0.035)]" aria-labelledby="services-heading">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#efede9] dark:border-line px-5 py-5 sm:px-7">
            <div><p className="text-micro font-bold uppercase tracking-[0.17em] text-ink-3">SERVICE DIRECTORY</p><h2 id="services-heading" className="mt-1 text-lg font-semibold tracking-tight text-ink">Service availability</h2></div>
            <span className="text-xs text-ink-3">Open for orders, not live uptime</span>
          </div>
          <div className="divide-y divide-[#f0eeeb] dark:divide-line">
            {rows.map((row) => {
              const configured = row.state === "buy" || row.state === "free";
              return <div key={row.name} className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:gap-8 sm:px-7">
                <div className="flex min-w-0 gap-3.5">
                  <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${configured ? "bg-emerald-500" : "bg-amber-400"}`} />
                  <div><h3 className="text-sm font-semibold text-ink">{row.name}</h3><p className="mt-1 max-w-xl text-[0.8125rem] leading-6 text-ink-2">{row.detail}</p>{row.href && <Link href={row.href} className="tap mt-2 inline-flex items-center gap-1 text-xs font-semibold text-lav-700 hover:underline">View service <ArrowRight className="h-3 w-3" /></Link>}</div>
                </div>
                <span className={`ml-6 w-fit shrink-0 rounded-full px-2.5 py-1 text-micro font-semibold sm:ml-0 ${configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{row.name === "Wallet payments & withdrawals" && configured ? "Available" : statusLabels[row.state]}</span>
              </div>;
            })}
          </div>
        </section>
        <div className="mt-5 flex flex-col gap-4 rounded-2xl bg-gradient-to-br from-[#272135] to-[#1a1426] border border-lav-200/10 px-6 py-6 text-white sm:flex-row sm:items-center sm:justify-between sm:px-7 shadow-xl">
          <div><h2 className="text-sm font-semibold">Need help with an order?</h2><p className="mt-1 text-xs leading-5 text-white/70">Contact support with your order or payment reference. Never share your password or verification code.</p></div>
          <Link href="/contact" className="tap-row inline-flex w-fit shrink-0 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold !text-slate-900 shadow-sm hover:bg-[#eeeaf6]" data-theme-ignore>Contact support <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
    </div>
  );
}
