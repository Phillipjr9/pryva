"use client";

import { useState, useEffect, type ComponentProps } from "react";
import { UsageGuide, type GuideKey } from "./UsageGuide";
import type { Instructions } from "@/lib/services/instructions";

// Immediate built-in guidance remains usable offline. A guide lookup never retries checkout.
export function useInstructions(kind: GuideKey, reference?: string) {
  const [loaded, setLoaded] = useState<{ query: string; content: Instructions }>();
  const query = new URLSearchParams({ kind, reference: reference ?? "" }).toString();
  useEffect(() => {
    if (!reference && kind !== "wallet") return;
    const controller = new AbortController();
    void fetch(`/api/orders/instructions?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const { content } = await response.json();
        if (content && !controller.signal.aborted) setLoaded({ query, content });
      }).catch(() => { /* Optional guidance must not block delivery. */ });
    return () => controller.abort();
  }, [kind, reference, query]);
  return loaded?.query === query ? loaded.content : undefined;
}

export function ConfirmationGuide(props: ComponentProps<typeof UsageGuide>) {
  const custom = useInstructions(props.kind, props.reference);
  return <UsageGuide {...props} custom={custom} />;
}
