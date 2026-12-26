import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const next = request.nextUrl.searchParams.get("next") || "/dashboard/services?category=numbers";
  return NextResponse.redirect(new URL(`/api/auth/demo?next=${encodeURIComponent(next)}`, request.url));
}
