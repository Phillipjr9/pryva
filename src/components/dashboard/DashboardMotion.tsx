"use client";

import { useEffect } from "react";

/**
 * Tells `[data-spotlight]` cards where the pointer is. One listener on the
 * document rather than one per card: the shell outlives every page, and cards
 * arrive later through navigation, streaming and "show more".
 */
export function DashboardMotion() {
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    function move(event: PointerEvent) {
      const card = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-spotlight]") : null;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      card.style.setProperty("--my", `${event.clientY - rect.top}px`);
    }
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, []);

  return null;
}
