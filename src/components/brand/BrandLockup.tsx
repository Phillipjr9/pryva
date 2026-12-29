import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/platform/utils";

/**
 * The Pryva lockup — the glossy 3D "P" mark plus the wordmark.
 *
 * One component so the brand is identical in the header, the footer, the
 * dashboard, the admin bar and the auth screens. The mark is a transparent PNG
 * (`public/images/brand/pryva-mark.png`), so it sits on cream, white or dark
 * without a baked background; the favicon/apple-touch files are generated from
 * the same master.
 */

const MARK_SRC = "/images/brand/pryva-mark.png";

type Size = "xs" | "sm" | "md" | "lg" | "xl";

const MARK_PX: Record<Size, number> = { xs: 26, sm: 34, md: 42, lg: 52, xl: 72 };
const TEXT_CLASS: Record<Size, string> = {
  xs: "text-[1rem]",
  sm: "text-[1.375rem]",
  md: "text-[1.5rem]",
  lg: "text-[1.875rem]",
  xl: "text-[2.4rem]",
};

export function BrandMark({
  size = "sm",
  className,
  priority = false,
}: {
  size?: Size;
  className?: string;
  priority?: boolean;
}) {
  const px = MARK_PX[size];
  return (
    <picture className="contents">
      <source type="image/webp" srcSet="/images/brand/pryva-mark.webp" />
    <Image
      src={MARK_SRC}
      alt=""
      aria-hidden="true"
      width={px}
      height={px}
      fetchPriority={priority ? "high" : undefined}
      loading={priority ? "eager" : "lazy"}
      // The art already carries its own perspective; a shadow here would double it.
      className={cn("select-none object-contain", className)}
      style={{ width: px, height: px }}
    />
    </picture>
  );
}

export function BrandLockup({
  size = "sm",
  href = "/",
  prefetch,
  tone = "auto",
  showName = true,
  className,
  priority = false,
}: {
  size?: Size;
  href?: string | null;
  prefetch?: false;
  /** `auto` follows the theme tokens; `light` forces white text (dark panels). */
  tone?: "auto" | "light";
  showName?: boolean;
  className?: string;
  priority?: boolean;
}) {
  const content = (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <BrandMark size={size} priority={priority} />
      {showName && (
        <span
          className={cn(
            "brand-wordmark whitespace-nowrap leading-tight",
            TEXT_CLASS[size],
            tone === "light" ? "text-white" : "text-ink",
          )}
        >
          Pryva<span className={cn("brand-wordmark-accent", tone === "light" ? "text-[#cfb8f6] dark:text-lav-300" : "text-lav-700")}>Logs</span>
        </span>
      )}
    </span>
  );

  if (!href) return content;

  return (
    <Link prefetch={prefetch}
      href={href}
      aria-label="PryvaLogs home"
      className="tap inline-flex shrink-0 items-center rounded-xl outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-lav-400"
    >
      {content}
    </Link>
  );
}
