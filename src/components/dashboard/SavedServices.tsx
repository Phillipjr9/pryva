"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SERVICES, SERVICE_IDS, type ServiceId } from "@/lib/services/registry";

function read(storage: Storage, key: string): ServiceId[] {
  const raw: unknown = JSON.parse(storage.getItem(key) ?? "[]");
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is ServiceId => SERVICE_IDS.includes(id)))];
}

/** Store category IDs only. Recent visits expire with the tab; favourites persist. */
export function SavedServices({ hidden = [], userId, current, onChoose }: {
  hidden?: string[]; userId: string; current?: ServiceId | "all"; onChoose?: (id: ServiceId) => void;
}) {
  const favKey = `pryva:favourites:v1:${userId}`;
  const recentKey = `pryva:recent:v1:${userId}`;
  const [saved, setSaved] = useState<ServiceId[]>([]);
  const [recent, setRecent] = useState<ServiceId[]>([]);
  const [notice, setNotice] = useState("");
  const selected = current && current !== "all" ? current : null;

  useEffect(() => {
    function sync() {
      try { setSaved(read(localStorage, favKey)); } catch { setSaved([]); }
    }
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [favKey]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const previous = read(sessionStorage, recentKey);
        const next = selected ? [selected, ...previous.filter(id => id !== selected)].slice(0, 5) : previous;
        if (selected) sessionStorage.setItem(recentKey, JSON.stringify(next));
        setRecent(next);
      } catch { setRecent([]); }
    });
    return () => { active = false; };
  }, [selected, recentKey]);

  function toggle(id: ServiceId) {
    const next = saved.includes(id) ? saved.filter(item => item !== id) : [id, ...saved];
    setSaved(next);
    try { localStorage.setItem(favKey, JSON.stringify(next)); setNotice(""); }
    catch { setNotice("Browser storage is unavailable. Changes only apply on this page."); }
  }

  const favourites = saved.filter(id => !hidden.includes(id));
  const visits = recent.filter(id => !hidden.includes(id) && id !== selected && !saved.includes(id));
  if (!selected && !favourites.length && !visits.length && !notice) return null;
  function shortcut(id: ServiceId) {
    const label = SERVICES.find(entry => entry.id === id)?.label;
    const style = "tap-row inline-flex items-center rounded-full border border-lav-200 dark:border-line bg-lav-50 dark:bg-lav-800/30 px-3 py-2 text-meta font-medium text-lav-800 dark:text-lav-200 hover:border-lav-400 dark:hover:border-lav-500/50";
    return onChoose ? <button key={id} type="button" className={style} onClick={() => onChoose(id)}>{label}</button>
      : <Link key={id} prefetch={false} className={style} href={`/dashboard/services?category=${id}`}>{label}</Link>;
  }
  return <section aria-label="Service shortcuts" className="mt-3 space-y-3 border-t border-line pt-3">
    {selected && <button type="button" className="tap text-meta font-semibold text-lav-700" aria-pressed={saved.includes(selected)} onClick={() => toggle(selected)}>
      {saved.includes(selected) ? "★ Remove from favourites" : "☆ Add to favourites"}
    </button>}
    {favourites.length > 0 && <div className="flex flex-wrap items-center gap-2"><strong className="text-meta">Favourites</strong>{favourites.map(shortcut)}</div>}
    {visits.length > 0 && <div className="flex flex-wrap items-center gap-2">
      <strong className="text-meta">Recently viewed</strong>{visits.map(shortcut)}
      <button type="button" className="tap text-meta text-ink-3 underline" onClick={() => {
        setRecent([]);
        try { sessionStorage.removeItem(recentKey); } catch { setNotice("Could not clear browser storage."); }
      }}>Clear recent</button>
    </div>}
    {notice && <p role="status" className="text-meta text-ink-2">{notice}</p>}
  </section>;
}
