"use client";

import { useState } from "react";
import { BrandIcon } from "@/components/BrandIcon";
import { DigitalProductIcon } from "@/components/DigitalProductIcon";
import { NetworkBadge } from "@/components/NetworkBadge";
import { ServiceGlyph } from "@/components/ServiceGlyph";
import type { ExplorerArtwork } from "@/lib/services/service-explorer";

/**
 * A neutral tile that names the listing without borrowing another brand's mark.
 *
 * Used when no verified mark exists for a listing, or when a mark fails to
 * load. It is deliberately not a logo: the listing's own first letter, so a
 * customer can still tell rows apart instead of seeing a blank space.
 */
function MonogramTile({ name, size = 36 }: { name: string; size?: number }) {
  const clean = name.trim().replace(/^[^\p{L}\p{N}]+/u, "");
  const letter = (clean[0] ?? "?").toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-lav-200/80 dark:border-line bg-gradient-to-br from-lav-100 via-lav-50 to-white dark:from-lav-900/40 dark:via-lav-800/30 dark:to-lav-950/20 text-lav-800 dark:text-lav-200 shadow-xs ring-1 ring-lav-100/50 dark:ring-lav-800/30"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.44), fontWeight: 700, lineHeight: 1 }}
    >
      {letter}
    </span>
  );
}

/** A hostname only — never a URL, port, credential or IP — before it reaches an image request. */
function isHostname(domain: string): boolean {
  return domain.length > 0 && domain.length <= 253 &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain);
}

/**
 * Every listing gets its own tile. Only known marks are rendered — an unknown
 * site never borrows another brand's logo — but a listing is never left blank:
 * a site with a verified domain shows its own published favicon, a Pryva
 * service shows its own glyph, and anything else shows its own initial.
 */
export function ListingArtwork({ artwork, name }: { artwork: ExplorerArtwork; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (artwork.kind === "brand") return <BrandIcon brand={artwork.name} size={36} decorative />;
  if (artwork.kind === "network") return <NetworkBadge provider={artwork.name} size={36} />;
  if (artwork.kind === "digital-product") return <DigitalProductIcon name={name} artwork={artwork.art} size={36} />;
  if (artwork.kind === "service") return <ServiceGlyph service={artwork.name} size="sm" decorative />;
  if (artwork.kind === "unidentified-inbox") return <MonogramTile name={name} />;
  const src = artwork.kind === "simple-icon" && artwork.version === "16.36.0" && /^[a-z0-9-]{1,80}$/.test(artwork.slug)
    ? `/api/brand-icons/${artwork.slug}`
    : artwork.kind === "verified-brand-logo" && /^[a-z0-9-]{1,80}$/.test(artwork.slug)
      ? `/verification-logos/${artwork.slug}.${artwork.format === "png" ? "png" : "svg"}`
    : artwork.kind === "site-favicon" && isHostname(artwork.domain)
      ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(artwork.domain)}&sz=64` : null;
  if (!src || src === failedSrc) return <MonogramTile name={name} />;
  return (
    <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-lav-200/80 dark:border-line bg-white dark:bg-[#181228] p-1.5 shadow-xs ring-1 ring-lav-100/50 dark:ring-lav-800/30">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={36} height={36} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} className="h-full w-full object-contain" />
    </span>
  );
}
