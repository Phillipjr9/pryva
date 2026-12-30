"use client";

import { useId } from "react";

export type QuickShortcut = { key: string; label: string };

/** A compact, keyboard-accessible list of shortcuts rendered directly for immediate access. */
export function QuickShortcuts({
  label, title, description, options, selected, onSelect, onClear, clearLabel = "Clear quick search", alwaysShowClear = false,
}: {
  label: string;
  title: string;
  description: string;
  options: readonly QuickShortcut[];
  selected: string | null;
  onSelect: (key: string) => void;
  onClear: () => void;
  clearLabel?: string;
  alwaysShowClear?: boolean;
}) {
  const listId = useId();
  if (!options.length && !selected) return null;

  return <div role="group" aria-label={label} className="mt-4 min-w-0">
    <p className="text-meta font-semibold text-ink">{title}</p>
    <p className="mt-1 text-micro leading-relaxed text-ink-3">{description}</p>
    <div id={listId} className="relative mt-2 flex max-w-full flex-wrap gap-2">
      {options.map((option) => <button
        key={option.key}
        type="button"
        aria-pressed={selected === option.key}
        onClick={() => onSelect(option.key)}
        className={`min-h-11 sm:min-h-10 max-w-full rounded-full border px-3 py-1.5 text-left text-meta font-medium [overflow-wrap:anywhere] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lav-600 ${selected === option.key ? "border-lav-600 bg-lav-700 text-white" : "border-line bg-white text-lav-700 hover:border-lav-300"}`}
      >{option.label}</button>)}
    </div>
    {(selected || alwaysShowClear) && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-meta font-semibold text-lav-700">
      <button type="button" onClick={onClear} className="min-h-9 hover:underline">{clearLabel}</button>
    </div>}
  </div>;
}
