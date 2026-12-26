"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { explorerCountry, type ExplorerFilter, type ExplorerCategory } from "@/lib/services/service-explorer";
import { customerReadinessSummary, type ServiceReadinessEntry } from "@/lib/services/service-states";
import { CategorySelect } from "./CategorySelect";
import { ServiceDirectory } from "./ServiceDirectory";
import { SavedServices } from "./SavedServices";
import { CountrySelector } from "./CountrySelector";

const countryKey = "pryva:selected-country";

export function MarketplaceHome({ hidden = [], userId, initialCountry, ranked, readiness }: {
  hidden?: string[]; userId: string; initialCountry: string | null; ranked: ExplorerCategory[]; readiness: ServiceReadinessEntry[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [country, setCountry] = useState(explorerCountry(initialCountry)?.code ?? "ng");
  useEffect(() => {
    try {
      if (initialCountry) localStorage.setItem(countryKey, initialCountry);
      else {
        const remembered = explorerCountry(localStorage.getItem(countryKey));
        if (remembered) queueMicrotask(() => setCountry(remembered.code));
      }
    } catch { /* Storage is optional. */ }
  }, [initialCountry]);

  function choose(category: ExplorerFilter) {
    const params = new URLSearchParams({ country });
    if (category === "all") params.set("browse", "1");
    else params.set("category", category);
    start(() => router.push(category === "accounts" ? "/dashboard/accounts" : `/dashboard/services?${params}`));
  }

  return <div className="grid gap-5" aria-busy={pending}>
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-[1.6rem] font-bold text-ink sm:text-[1.85rem]">Marketplace</h1>
      <Link prefetch={false} href="/dashboard/orders" className="tap text-meta font-bold text-lav-700 hover:text-lav-800">My orders →</Link>
    </div>
    <section className="glass-panel rounded-[1.75rem] p-5 shadow-[0_8px_32px_-8px_rgba(79,59,131,0.08)] sm:p-6">
      <h2 className="text-[1.125rem] font-bold text-ink">Choose a service</h2>
      {customerReadinessSummary(readiness) && <p className="mt-1 text-meta text-ink-3">{customerReadinessSummary(readiness)} Stock is checked on each listing.</p>}
      <CategorySelect hidden={hidden} category="all" readiness={readiness} chooseCategory={choose} />
      <SavedServices hidden={hidden} userId={userId} current="all" onChoose={choose} />
      {pending && <p role="status">Loading listings…</p>}
      <ServiceDirectory hidden={hidden} ranked={ranked} readiness={readiness} choose={choose} browse={() => choose("all")} />
      {!hidden.includes("email") && <Link prefetch={false} href="/dashboard/inbox" className="tap mt-4 inline-block text-meta font-bold text-lav-700 underline underline-offset-2">Open the free temporary inbox</Link>}
    </section>
    <section className="glass-panel rounded-[1.75rem] p-5 shadow-xs">
      <h2 className="mb-2.5 font-bold text-ink">Country for relevant offers</h2>
      <CountrySelector id="service-country" value={country} onChange={code => {
        setCountry(code);
        try { localStorage.setItem(countryKey, code); } catch { /* Storage is optional. */ }
        window.history.replaceState(null, "", `?country=${encodeURIComponent(code)}`);
      }} />
    </section>
  </div>;
}
