"use client";

import { useEffect, useRef } from "react";

/**
 * Pointer and scroll effects for the homepage, added after hydration so the
 * prerendered HTML stays static. Everything here is decorative: it writes CSS
 * custom properties and the stylesheet decides what they do. Reduced-motion
 * visitors and touch-only devices get the static page.
 */
export function HomeMotion() {
  const bar = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let frame = 0;

    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const progress = max > 0 ? Math.min(1, window.scrollY / max) : 0;
        if (bar.current) bar.current.style.transform = `scaleX(${progress})`;
      });
    };
    // Nothing to draw at the top of the page, so don't measure during start-up.
    if (window.scrollY > 0) onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const cleanups: Array<() => void> = [];
    if (!reduce && finePointer) {
      document.querySelectorAll<HTMLElement>("[data-spotlight]").forEach((node) => {
        const move = (event: PointerEvent) => {
          const rect = node.getBoundingClientRect();
          node.style.setProperty("--mx", `${event.clientX - rect.left}px`);
          node.style.setProperty("--my", `${event.clientY - rect.top}px`);
        };
        node.addEventListener("pointermove", move);
        cleanups.push(() => node.removeEventListener("pointermove", move));
      });

      document.querySelectorAll<HTMLElement>("[data-tilt]").forEach((node) => {
        const move = (event: PointerEvent) => {
          const rect = node.getBoundingClientRect();
          const x = (event.clientX - rect.left) / rect.width - 0.5;
          const y = (event.clientY - rect.top) / rect.height - 0.5;
          node.style.setProperty("--rx", `${(-y * 6).toFixed(2)}deg`);
          node.style.setProperty("--ry", `${(x * 8).toFixed(2)}deg`);
        };
        const leave = () => {
          node.style.setProperty("--rx", "0deg");
          node.style.setProperty("--ry", "0deg");
        };
        node.addEventListener("pointermove", move);
        node.addEventListener("pointerleave", leave);
        cleanups.push(() => {
          node.removeEventListener("pointermove", move);
          node.removeEventListener("pointerleave", leave);
        });
      });

      document.querySelectorAll<HTMLElement>("[data-magnetic]").forEach((node) => {
        const move = (event: PointerEvent) => {
          const rect = node.getBoundingClientRect();
          const x = event.clientX - rect.left - rect.width / 2;
          const y = event.clientY - rect.top - rect.height / 2;
          node.style.transform = `translate(${x * 0.18}px, ${y * 0.28}px)`;
        };
        const leave = () => { node.style.transform = ""; };
        node.addEventListener("pointermove", move);
        node.addEventListener("pointerleave", leave);
        cleanups.push(() => {
          node.removeEventListener("pointermove", move);
          node.removeEventListener("pointerleave", leave);
        });
      });
    }

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      cleanups.forEach((fn) => fn());
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px]">
      <div ref={bar} className="scroll-progress h-full origin-left bg-gradient-to-r from-lav-400 via-lav-600 to-peach" style={{ transform: "scaleX(0)" }} />
    </div>
  );
}
