"use client";

import { useSyncExternalStore } from "react";
import { Eye, EyeOff } from "@/components/icons";

const key = "pryva:mask-balance";
let fallback = false;
function subscribe(update: () => void) {
  window.addEventListener(key, update);
  return () => window.removeEventListener(key, update);
}
function masked() {
  try { return sessionStorage.getItem(key) === "yes"; } catch { return fallback; }
}
export function useBalanceMasked() {
  return useSyncExternalStore(subscribe, masked, () => true);
}
export function BalanceDisplay({ amount }: { amount: string }) {
  const hidden = useBalanceMasked();
  const Icon = hidden ? Eye : EyeOff;
  return <span className="flex flex-wrap items-center gap-x-2">
    <span key={hidden ? "hidden" : "shown"} className="dash-swap min-w-0">{hidden ? "••••••" : amount}</span>
    <button type="button" aria-label={hidden ? "Show balance" : "Hide balance"}
      className="grid size-11 place-items-center rounded-full text-white/90 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
      onClick={() => {
        fallback = !hidden;
        try { sessionStorage.setItem(key, fallback ? "yes" : "no"); } catch { /* Private browsing. */ }
        window.dispatchEvent(new Event(key));
      }}><Icon width={19} height={19} aria-hidden="true" /></button>
  </span>;
}
