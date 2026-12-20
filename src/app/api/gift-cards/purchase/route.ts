import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Issuance is retired. Existing records and redemption are preserved. */
export async function POST(_request: Request) {
  return NextResponse.json({ error: "New wallet gift cards are no longer available." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
