"use client";

import { useEffect } from "react";
import { Search } from "@/components/icons";

export function CommandPaletteTrigger({ onClick }: { onClick: () => void }) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onClick();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClick]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Search the dashboard"
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-white/70 dark:bg-lav-50/40 text-meta font-semibold text-ink-2 transition-colors hover:bg-white dark:hover:bg-lav-100/50 hover:text-ink lg:h-auto lg:min-h-9 lg:w-auto lg:px-3 lg:py-2"
    >
      <Search className="h-5 w-5 lg:hidden" aria-hidden="true" />
      <span className="hidden lg:inline">Search</span>
    </button>
  );
}
