import * as icons from "simple-icons";

type SimpleIcon = { slug: string; svg: string };

// Serve only marks bundled in the pinned Simple Icons package (CC0). No remote
// image requests, arbitrary URLs, or supplier-provided SVG enter this endpoint.
const marks = new Map<string, string>(
  (Object.values(icons) as unknown as SimpleIcon[])
    .filter((icon): icon is SimpleIcon => Boolean(icon && typeof icon.slug === "string" && typeof icon.svg === "string"))
    .map((icon) => [icon.slug, icon.svg]),
);

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return new Response(null, { status: 404 });
  const svg = marks.get(slug);
  if (!svg) return new Response(null, { status: 404 });
  return new Response(svg, { headers: {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
  } });
}
