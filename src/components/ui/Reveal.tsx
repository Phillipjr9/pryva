"use client";

import { useEffect, useRef, type ReactNode } from "react";

/*
 * One observer serves every block on the page. Its first callback reports each
 * block's position after the browser has laid the page out, so deciding what
 * starts hidden never measures inside an effect. Measuring and then changing a
 * class block by block forced a style recalculation for each one.
 */
let observer: IntersectionObserver | null = null;
const settled = new WeakSet<Element>();

function show(node: Element) {
  node.classList.remove("reveal-pending");
  node.classList.add("is-visible");
  observer?.unobserve(node);
}

function getObserver() {
  observer ??= new IntersectionObserver(
    (entries) => {
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;
      for (const entry of entries) {
        const { top, bottom } = entry.boundingClientRect;
        const first = !settled.has(entry.target);
        settled.add(entry.target);
        if (entry.isIntersecting || (first && top < viewportHeight * 0.92 && bottom > 0)) show(entry.target);
        else if (first) entry.target.classList.add("reveal-pending");
      }
    },
    { threshold: 0.08, rootMargin: "0px 0px -40px 0px" },
  );
  return observer;
}

export function Reveal({
  children,
  className = "",
  delay = 0,
  variant = "up",
}: {
  variant?: "up" | "blur" | "scale" | "left" | "right";
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    settled.delete(node);
    getObserver().observe(node);
    return () => observer?.unobserve(node);
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal reveal-${variant} ${className}`.trim()}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}
