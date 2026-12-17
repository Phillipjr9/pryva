"use client";
import { BrandIcon } from "./BrandIcon";

const platforms = {
  verification: ["WhatsApp", "Facebook", "Telegram", "Instagram", "TikTok", "Google"],
  social: ["Instagram", "Facebook", "TikTok", "YouTube", "Telegram", "WhatsApp"],
} as const;
const brands = { WhatsApp: "whatsapp", Facebook: "facebook", Telegram: "telegram", Instagram: "instagram", TikTok: "tiktok", Google: "google", YouTube: "youtube", Gmail: "gmail" } as const;

// Search terms, not inventory. Rendering these never starts supplier requests.
export function PopularPlatforms({ service, query, onSearch }: {
  service: keyof typeof platforms; query: string; onSearch: (term: string) => void;
}) {
  return <div role="group" aria-label="Popular searches" className="my-3">
    <div className="mb-2 flex items-center justify-between text-meta font-semibold">
      Popular searches
      {query && <button type="button" className="text-lav-700 hover:underline" onClick={() => onSearch("")}>Clear search</button>}
    </div>
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {platforms[service].map(name => {
        const selected = name.toLowerCase() === query.trim().toLowerCase();
        return <button key={name} type="button" aria-label={`Search ${name}`} aria-pressed={selected}
          onClick={() => onSearch(selected ? "" : name)}
          className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-lav-500 ${selected ? "border-lav-500 bg-lav-50 text-lav-800" : "border-line bg-white text-ink hover:border-lav-400"}`}>
          <BrandIcon brand={brands[name]} size={28} decorative />{name}
        </button>;
      })}
    </div>
  </div>;
}
