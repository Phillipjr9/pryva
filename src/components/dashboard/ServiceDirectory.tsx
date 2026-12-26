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
const featured: ServiceId[] = ["verification", "accounts", "social", "numbers", "data", "esim"];

export function ServiceDirectory({ hidden = [], ranked, readiness, choose, browse }: {
  hidden?: string[]; ranked: ServiceId[]; readiness: ServiceReadinessEntry[]; choose: (id: ServiceId) => void; browse: () => void;
}) {
  const visible = (id: ServiceId) => !hidden.includes(id);
  ranked = ranked.filter(visible);
  const top = [...new Set([...featured.slice(0, 3), ...ranked, ...featured])].filter(visible).slice(0, 6);
  function tiles(ids: readonly ServiceId[]) {
    return <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5">
      {ids.map(id => {
        const service = serviceById(id);
        const state = readiness.find(entry => entry.id === id)?.state;
        const style = "glass-card-elevated flex min-w-0 flex-col items-start gap-2.5 rounded-2xl p-3.5 text-left focus-visible:ring-2 focus-visible:ring-lav-500 sm:p-4";
        const content = <>
          <ServiceGlyph service={icons[id]} size="sm" decorative />
          <span className="text-[0.9375rem] font-bold text-ink">{id === "topups" && hidden.includes("stars") ? "Digital top-ups" : service.label}</span>
          {id === "verification" && <span aria-hidden="true" className="text-meta text-ink-2">Receive an SMS code</span>}
          {id === "accounts" && <span aria-hidden="true" className="text-meta text-ink-2">Buy a social or email account</span>}
          {id === "social" && <span aria-hidden="true" className="text-meta text-ink-2">Followers, likes & views</span>}
          {state && state !== "buy" && <span className="mt-auto inline-block rounded-md bg-cream px-2 py-0.5 text-micro font-medium text-ink-3">{SERVICE_STATE_LABEL[state]}</span>}
        </>;
        const href = shops[id];
        return href ? <Link key={id} prefetch={false} href={href} className={style}>{content}</Link>
          : <button type="button" key={id} onClick={() => choose(id)} className={style}>{content}</button>;
      })}
    </div>;
  }
  return <section className="mt-5 border-t border-lav-200/70 pt-5">
    <h2 className="text-[1rem] font-bold text-ink">Featured services</h2>
    <p className="mt-0.5 text-meta text-ink-3">Choose a service to load current listings.</p>
    {tiles(top)}
    <h2 className="mt-6 text-[1rem] font-bold text-ink">More services</h2>
    {tiles(SERVICE_IDS.filter(id => visible(id) && !top.includes(id)))}
    <button type="button" className="btn btn-ghost mt-5 w-full font-bold shadow-xs hover:border-lav-300" onClick={browse}>Browse and search all listings</button>
  </section>;
}
