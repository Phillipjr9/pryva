import { NextRequest, NextResponse } from "next/server";

import { requireAuthApi } from "@/lib/identity/auth";
import { isSameOriginMutation } from "@/lib/platform/net";
import { getTicketForUser, sendTicketTranscript } from "@/lib/support/support-tickets";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const TICKET_ID = /^[0-9a-f-]{36}$/i;

export async function POST(request: NextRequest, { params }: Params) {
  const user = await requireAuthApi();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Invalid origin." }, { status: 403 });

  const { id } = await params;
  if (!TICKET_ID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const ticket = await getTicketForUser(user.id, id);
  if (!ticket) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const success = await sendTicketTranscript(ticket.id, { force: true });
  if (!success) {
    return NextResponse.json({ error: "Failed to send chat transcript email." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    sentAt: new Date().toISOString(),
  });
}
