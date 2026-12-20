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
  description: "Check which PryvaLogs services are configured for ordering and understand what this page can verify.",
};
export const dynamic = "force-dynamic";

type Row = { name: string; detail: string; state: ServiceState; href?: string };
const statusLabels: Record<ServiceState, string> = {
  buy: "Ordering configured", free: "Configured", paused: "Ordering paused", preview: "Catalogue only",
  unavailable: "Not connected", demo: "Preview only",
};

export default async function StatusPage() {
  const entries = await applySalesControls(readServiceReadiness());
  const entry = (id: string, name: string, href: string): Row => {
    const item = entries.find((value) => value.id === id);
    return { name, href, state: item?.state ?? "unavailable", detail: item?.detail ?? "Configuration could not be confirmed." };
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
    { name: "Temporary email", href: "/email-otp", state: unavailable ? "demo" : emailConfigured ? "free" : "unavailable", detail: emailConfigured ? "The inbox tool is configured. Mailbox and message availability depend on the provider." : "New inbox creation is not configured in this environment; existing inboxes may still be accessible." },
    { name: "Wallet payments & withdrawals", href: "/dashboard/wallet", state: unavailable ? "demo" : walletConfigured ? "buy" : "unavailable", detail: walletConfigured ? "The payment provider is configured. Payments and withdrawals are confirmed individually; this is not a bank or provider health check." : "Payment processing is not configured in this environment." },
  ];
  return (
    <div className="min-h-screen bg-[#f8f7f4] pb-20 pt-12 sm:pt-20">
      <div className="shell max-w-5xl">
        <div className="mb-9 flex items-center gap-2 text-[0.7rem] font-bold uppercase tracking-[0.18em] text-ink-3">
          <Link href="/" className="hover:text-ink">PryvaLogs</Link><span aria-hidden="true">/</span><span className="text-ink">Service status</span>
        </div>
        <div className="grid gap-7 md:grid-cols-[1fr_280px] md:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#ded9ed] bg-white px-3 py-1.5 text-xs font-semibold text-[#655588]">
              <span className="h-2 w-2 rounded-full bg-[#8873bd]" /> SERVICE AVAILABILITY
            </span>
            <h1 className="mt-5 text-[2.3rem] font-semibold leading-[1.08] tracking-[-0.045em] text-ink sm:text-5xl">A clearer view of<br className="hidden sm:block" /> your services.</h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-ink-2 sm:text-base">See which services are set up on this deployment and where to go if you need help with an order.</p>
          </div>
          <div className="rounded-2xl border border-[#e5e0ef] bg-[#f1edf8] p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#443663]"><Shield className="h-4 w-4" /> About this page</div>
            <p className="mt-2 text-xs leading-5 text-[#655b75]">Configuration only. Live uptime, incidents and supplier stock are not monitored here.</p>
          </div>
        </div>

        <section className="mt-10 overflow-hidden rounded-2xl border border-[#e8e5e0] bg-white shadow-[0_8px_35px_rgba(35,27,47,0.035)]" aria-labelledby="services-heading">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#efede9] px-5 py-5 sm:px-7">
            <div><p className="text-[0.65rem] font-bold uppercase tracking-[0.17em] text-ink-3">SERVICE DIRECTORY</p><h2 id="services-heading" className="mt-1 text-lg font-semibold tracking-tight text-ink">Service availability</h2></div>
            <span className="text-xs text-ink-3">Configuration, not live health</span>
          </div>
          <div className="divide-y divide-[#f0eeeb]">
            {rows.map((row) => {
              const configured = row.state === "buy" || row.state === "free";
              return <div key={row.name} className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:gap-8 sm:px-7">
                <div className="flex min-w-0 gap-3.5">
                  <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${configured ? "bg-emerald-500" : "bg-amber-400"}`} />
                  <div><h3 className="text-sm font-semibold text-ink">{row.name}</h3><p className="mt-1 max-w-xl text-[0.8125rem] leading-6 text-ink-2">{row.detail}</p>{row.href && <Link href={row.href} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-lav-700 hover:underline">View service <ArrowRight className="h-3 w-3" /></Link>}</div>
                </div>
                <span className={`ml-6 w-fit shrink-0 rounded-full px-2.5 py-1 text-[0.7rem] font-semibold sm:ml-0 ${configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{row.name === "Wallet payments & withdrawals" && configured ? "Configured" : statusLabels[row.state]}</span>
              </div>;
            })}
          </div>
        </section>
        <div className="mt-5 flex flex-col gap-4 rounded-2xl bg-[#272135] px-6 py-6 text-white sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div><h2 className="text-sm font-semibold">Need help with an order?</h2><p className="mt-1 text-xs leading-5 text-white/70">Contact support with your order or payment reference. Never share your password or verification code.</p></div>
          <Link href="/contact" className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#272135] hover:bg-[#eeeaf6]">Contact support <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
    </div>
  );
}
