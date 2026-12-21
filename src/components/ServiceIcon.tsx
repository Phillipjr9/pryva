"use client";

import { BrandIcon, type BrandIconProps } from "@/components/BrandIcon";
import { ServiceGlyph, sizeMap, type DigitalServiceType, type ServiceIconProps } from "./ServiceGlyph";
export { CategoryIcon, getCategoryName, getServiceName, type ServiceType } from "./ServiceGlyph";

/**
 * Two kinds of thing, two kinds of mark.
 *
 * Third-party products are *brands*, so they show the real logo (`BrandIcon`,
 * path data from the official open icon sets). Netflix, Spotify, Canva and the
 * rest are never drawn by hand and never generated.
 *
 * Pryva's own catalogue — virtual numbers, eSIM, proxies, an inbox — has no
 * official logo to reproduce, so it is drawn from the same stroked 24×24 set as
 * the rest of the interface (`@/components/icons`). It used to be a shelf of
 * generated 3D renders; those are gone. A flat glyph stays legible at 20 px,
 * costs no bytes over the wire, inherits `currentColor`, and cannot fall out of
 * step with the icons beside it.
 *
 * The mapping and the customer-facing surfaces are pinned by
 * src/test/service-logos.test.tsx.
 */
const digitalServiceBrands: Record<DigitalServiceType, BrandIconProps["brand"]> = {
  netflix: "netflix",
  spotify: "spotify",
  youtube: "youtube",
  disney: "disney-plus",
  chatgpt: "chatgpt",
  canva: "canva",
};

export function ServiceIcon({ service, size = "md", className = "", decorative = false }: ServiceIconProps) {
  const pixelSize = sizeMap[size];
  if (service in digitalServiceBrands) {
    return (
      <BrandIcon
        brand={digitalServiceBrands[service as DigitalServiceType]}
        size={pixelSize}
        variant="tile"
        decorative={decorative}
        className={className}
      />
    );
  }
  return <ServiceGlyph service={service} size={size} className={className} decorative={decorative} />;
}
