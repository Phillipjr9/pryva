"use client";

import { useState } from "react";
import { BrandIcon } from "@/components/BrandIcon";
import { DigitalProductIcon } from "@/components/DigitalProductIcon";
import { NetworkBadge } from "@/components/NetworkBadge";
import type { ExplorerArtwork } from "@/lib/services/service-explorer";

/** Only known marks are rendered. Unknown sites do not borrow another brand. */
export function ListingArtwork({ artwork, name }: { artwork: ExplorerArtwork; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (artwork.kind === "brand") return <BrandIcon brand={artwork.name} size={36} decorative />;
  if (artwork.kind === "network") return <NetworkBadge provider={artwork.name} size={36} />;
  if (artwork.kind === "digital-product") return <DigitalProductIcon name={name} artwork={artwork.art} size={36} />;
  const src = artwork.kind === "simple-icon" && artwork.version === "16.36.0" && /^[a-z0-9-]{1,80}$/.test(artwork.slug)
    ? `/api/brand-icons/${artwork.slug}`
    : artwork.kind === "verified-brand-logo" && /^[a-z0-9-]{1,80}$/.test(artwork.slug)
      ? `/verification-logos/${artwork.slug}.${artwork.format === "png" ? "png" : "svg"}` : null;
  if (!src || src === failedSrc) return null;
  return <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-white p-1.5">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={src} alt="" width={36} height={36} loading="lazy" decoding="async" onError={() => setFailedSrc(src)} className="h-full w-full object-contain" />
  </span>;
}
