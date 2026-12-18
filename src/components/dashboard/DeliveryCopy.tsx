"use client";
import { useEffect, useRef, useState } from "react";

export function DeliveryCopy({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Copied");
    } catch {
      setFeedback("Select text to copy");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFeedback(""), 2400);
  }
  return <button type="button" onClick={copy} aria-live="polite"
    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-lav-700 px-3 text-xs font-semibold text-white hover:bg-lav-800 active:scale-95">
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {feedback === "Copied" ? <path d="m5 12 4 4L20 5"/> : <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/></>}
    </svg>{feedback || label}
  </button>;
}
