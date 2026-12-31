import { checkoutAudit } from "@/lib/admin/checkout-audit";
import { savedChecks } from "@/lib/admin/feed-warnings";
import { controlList, readControls } from "@/lib/services/sales-controls";
import { SalesPanel } from "./SalesPanel";
import Link from "next/link";
import { requireAdmin } from "@/lib/identity/auth";
import { readMonitor } from "@/lib/admin/supplier-monitor";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { FeedMonitor, LiveBalanceCheck } from "./FeedMonitor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  await requireAdmin("/admin/integrations");
  const [feeds, state, checks] = await Promise.all([readMonitor(), readControls(), savedChecks()]);
  const audit = checkoutAudit(state?.paused ?? null);
  const failed = feeds.filter(feed => feed.status === "Retry cooldown" || feed.status === "Store unavailable");
  const balances = feeds.filter(feed => feed.configured && feed.balance);
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[1.5rem] font-medium tracking-tight text-ink sm:text-[1.7rem]">Supplier management</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">Saved catalogue activity, not a live connection test. A refresh due after inactivity is normal. Fresh data does not guarantee stock or checkout.</p>
      </header>
      <nav aria-label="Supplier diagnostics" className="flex flex-wrap gap-3 text-meta font-semibold text-lav-700">
        {[["comparison", "Compare supplier costs"], ["suppliers", "Run live country & margin checks"], ["services", "Delivery history"], ["margin", "Pricing & margins"], ["stock", "Stock diagnostics"]].map(([path, title]) => (
          <Link key={path} href={`/admin/${path}`} prefetch={false} className="rounded-full border border-line bg-white px-4 py-2 hover:border-lav-300">{title}</Link>
        ))}
      </nav>
      <section className="card space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Checkout configuration</h2>
        <p className="text-meta text-ink-2">This deployment only. Global restrictions override every row. These checks do not verify credentials, balances, stock or delivery.</p>
        {audit.global.map(reason => <p key={reason} className="font-medium text-red-700">{reason}</p>)}
        <p className="text-sm">Paystack key mode: {audit.payment} · Resend settings: {audit.email ? "present" : "incomplete"}</p>
        <dl className="divide-y divide-line text-sm">{audit.rows.map(row => (
          <div key={row.name} className="grid gap-1 py-2 sm:grid-cols-2">
            <dt className="font-medium">{row.name}</dt>
            <dd className={row.issues.length ? "text-amber-800" : "text-ink-2"}>{row.issues.join(" · ") || "No local configuration issue detected"}</dd>
          </div>
        ))}</dl>
      </section>
      <section className="card space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Funding & feed alerts</h2>
        <p className="text-meta text-ink-2">Last saved checks, not live balances. Nightly checks are best effort. Warnings do not pause orders automatically.</p>
        {failed.map(feed => <p key={feed.id} className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{feed.scope}: {feed.status}. Check connectivity before reopening sales.</p>)}
        {!balances.length && <p className="text-sm text-ink-3">No balance checks configured.</p>}
        <div className="grid gap-2 sm:grid-cols-2">{balances.map(feed => {
          const check = checks.find(row => row.feed === feed.id);
          const stale = check && now - check.checkedAt.getTime() > 36 * 3600_000;
          return <div key={feed.id} className={`rounded-xl border p-3 text-sm ${stale || check?.warning ? "border-amber-500 text-ink" : "border-line"}`}>
            <strong>{feed.name} · {feed.scope}</strong> · Last saved: {check?.message ?? "Not checked"}
            {stale && <p className="text-amber-900">Over 36 hours old · refresh before relying on this check.</p>}
            {check && <p className="mt-1 text-meta">{check.checkedAt.toUTCString()}</p>}
            {!financialActionsUnavailable() && <LiveBalanceCheck id={feed.id} />}
          </div>;
        })}</div>
      </section>
      <SalesPanel key={state?.revision} initial={state && { revision: state.revision, paused: state.paused }} controls={controlList()} disabled={financialActionsUnavailable()} />
      <FeedMonitor feeds={feeds} disabled={financialActionsUnavailable()} />
    </div>
  );
}
