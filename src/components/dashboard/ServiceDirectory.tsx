import Link from "next/link";
import { ServiceGlyph, type ServiceType } from "@/components/ServiceGlyph";
import { SERVICE_IDS, serviceById, type ServiceId } from "@/lib/services/registry";
import { SERVICE_STATE_LABEL, type ServiceReadinessEntry } from "@/lib/services/service-states";

const icons: Record<ServiceId, ServiceType> = {
  numbers: "numbers", verification: "app-verification", social: "social-promotion", accounts: "accounts",
  data: "data", esim: "esim", proxies: "proxies", email: "email-otp", subscriptions: "subscriptions",
  games: "games", topups: "topups", "gift-cards": "gift-cards", prepaid: "prepaid", tools: "scheduled",
};
const shops: Partial<Record<ServiceId, string>> = {
  accounts: "/dashboard/accounts", proxies: "/dashboard/proxies", email: "/dashboard/inbox",
};
const featured: ServiceId[] = ["verification", "numbers", "social", "accounts", "data", "esim"];

export function ServiceDirectory({ hidden = [], ranked, readiness, choose, browse }: {
  hidden?: string[]; ranked: ServiceId[]; readiness: ServiceReadinessEntry[]; choose: (id: ServiceId) => void; browse: () => void;
}) {
  const visible = (id: ServiceId) => !hidden.includes(id);
  ranked = ranked.filter(visible);
  const top = ranked.length ? ranked : featured.filter(visible);
  function tiles(ids: readonly ServiceId[]) {
    return <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
      {ids.map(id => {
        const service = serviceById(id);
        const state = readiness.find(entry => entry.id === id)?.state;
        const style = "flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-line bg-white p-3 text-left transition-colors hover:border-lav-400 hover:bg-lav-50 focus-visible:ring-2 focus-visible:ring-lav-500 sm:p-4";
        const content = <>
          <ServiceGlyph service={icons[id]} size="sm" decorative />
          <span className="text-sm font-semibold text-ink">{id === "topups" && hidden.includes("stars") ? "Digital top-ups" : service.label}</span>
          {state && <span className="mt-auto text-micro text-ink-3">{SERVICE_STATE_LABEL[state]}</span>}
        </>;
        const href = shops[id];
        return href ? <Link key={id} prefetch={false} href={href} className={style}>{content}</Link>
          : <button type="button" key={id} onClick={() => choose(id)} className={style}>{content}</button>;
      })}
    </div>;
  }
  return <section className="mt-4 border-t border-line pt-4">
    <h2 className="font-semibold text-ink">{ranked.length ? "Most ordered" : "Featured services"}</h2>
    <p className="mt-1 text-meta text-ink-3">{ranked.length ? "Based on orders in the last 30 days. " : ""}Choose a service to load current listings.</p>
    {tiles(top)}
    <h2 className="mt-5 font-semibold text-ink">More services</h2>
    {tiles(SERVICE_IDS.filter(id => visible(id) && !top.includes(id)))}
    {!hidden.includes("stars") && <Link href="/dashboard/telegram-stars" prefetch={false} className="mt-3 block rounded-2xl border border-line bg-white p-4 text-sm font-semibold text-lav-700">Telegram Stars →</Link>}
    <button type="button" className="btn btn-ghost mt-4 w-full" onClick={browse}>Browse and search all listings</button>
  </section>;
}
