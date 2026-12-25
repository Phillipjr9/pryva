import Link from "next/link";
import type { ReactNode } from "react";

/** Shared breadcrumb and introduction for individual service screens. */
export function ServiceHeader({ title, icon, href = "/dashboard/services", back = "All services", children }: {
  title: string;
  icon?: ReactNode;
  href?: string;
  back?: string;
  children: ReactNode;
}) {
  return (
    <header className="min-w-0">
      <Link href={href} prefetch={false} className="tap mb-3 inline-flex items-center gap-2 text-meta font-semibold text-lav-700 hover:underline">
        <span aria-hidden="true">←</span> {back}
      </Link>
      <h1 className="flex items-center gap-2.5 text-[1.5rem] font-medium tracking-tight text-ink sm:text-[1.7rem]">{icon}{title}</h1>
      <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-2">{children}</p>
    </header>
  );
}
