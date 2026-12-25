"use client";
import { useState } from "react";
import { BrandIcon } from "./BrandIcon";
import type { BrandSlug } from "@/lib/content/brand-marks";

type Platform = { label: string; brand?: BrandSlug; query?: string };
const groups: { title: string; searches: Platform[] }[] = [
  { title: "Social media", searches: [
    { label: "Facebook", brand: "facebook" }, { label: "Instagram", brand: "instagram" },
    { label: "Threads", brand: "threads" }, { label: "LinkedIn", brand: "linkedin" },
    { label: "TikTok", brand: "tiktok" }, { label: "X / Twitter", brand: "x", query: "Twitter" },
    { label: "Reddit", brand: "reddit" }, { label: "YouTube", brand: "youtube" },
    { label: "Truth Social" }, { label: "Facebook + Instagram" },
  ] },
  { title: "Email & voice", searches: [
    { label: "Gmail", brand: "gmail" }, { label: "Google Voice", brand: "google" },
    { label: "WhatsApp", brand: "whatsapp" }, { label: "Telegram", brand: "telegram" },
    { label: "Yahoo Mail", brand: "yahoo", query: "Yahoo" }, { label: "Outlook", brand: "outlook" },
    { label: "Proton Mail", brand: "protonmail", query: "Protonmail" }, { label: "EduMail" },
  ] },
  { title: "Dating", searches: [
    { label: "Dating apps" }, { label: "Grindr" }, { label: "eHarmony" }, { label: "Badoo" },
  ] },
  { title: "Other", searches: [{ label: "Indeed" }, { label: "Google Ads", brand: "google" }, { label: "eSIM" }] },
];

export function AccountPlatforms({ query, onSearch }: { query: string; onSearch: (term: string) => void }) {
  const [group, setGroup] = useState(groups[0]);
  return <section aria-label="Featured account searches" className="mb-4">
    <div className="mb-2 flex items-center justify-between text-meta font-semibold">Find an account
      {query && <button type="button" onClick={() => onSearch("")} className="text-lav-700">Clear search</button>}
    </div>
    <div className="mb-2 flex flex-wrap gap-1 border-b border-line" role="group" aria-label="Account search groups">
      {groups.map(item => <button type="button" key={item.title} aria-pressed={group === item}
        onClick={() => setGroup(item)} className={`min-h-11 sm:min-h-10 border-b-2 px-1.5 text-xs font-semibold ${group === item ? "border-lav-600 text-lav-700" : "border-transparent text-ink-2"}`}>
        {item.title}
      </button>)}
    </div>
    <div className="flex flex-wrap gap-1.5">
      {group.searches.map(({ label, brand, query: term = label }) => {
        const selected = query.trim().toLowerCase() === term.toLowerCase();
        return <button type="button" key={label} aria-label={`Search ${label}`} aria-pressed={selected}
          onClick={() => onSearch(selected ? "" : term)}
          className={`inline-flex min-h-11 sm:min-h-10 items-center gap-1.5 rounded-xl border px-2 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-lav-500 ${selected ? "border-lav-500 bg-lav-50 text-lav-800" : "border-line bg-white hover:border-lav-400"}`}>
          {brand && <BrandIcon brand={brand} decorative size={19} />}{label}
        </button>;
      })}
    </div>
    {query && <p className="mt-2 break-words text-meta text-ink-2">Searching for: {query}</p>}
  </section>;
}
