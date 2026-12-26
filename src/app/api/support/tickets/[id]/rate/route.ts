import { NextRequest, NextResponse } from "next/server";

import { requireAuthApi } from "@/lib/identity/auth";
import { isSameOriginMutation } from "@/lib/platform/net";
import { isJsonRequest, readJsonWithLimit, RequestBodyTooLargeError } from "@/lib/platform/request-body";
import { getTicketForUser, rateTicket } from "@/lib/support/support-tickets";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const TICKET_ID = /^[0-9a-f-]{36}$/i;

export async function POST(request: NextRequest, { params }: Params) {
  const user = await requireAuthApi();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Invalid origin." }, { status: 403 });
  if (!isJsonRequest(request)) return NextResponse.json({ error: "Expected JSON." }, { status: 415 });

  const { id } = await params;
  if (!TICKET_ID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const ticket = await getTicketForUser(user.id, id);
  if (!ticket) return NextResponse.json({ error: "Not found." }, { status: 404 });

  let body: unknown;
  try {
    body = await readJsonWithLimit(request, 8_192);
  } catch (error) {
    return NextResponse.json(
      { error: "Payload too large." },
      { status: error instanceof RequestBodyTooLargeError ? 413 : 400 },
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { rating, feedback, reopen } = body as { rating?: unknown; feedback?: unknown; reopen?: unknown };

  const parsedRating = typeof rating === "number" ? rating : parseInt(String(rating), 10);
  if (isNaN(parsedRating) || parsedRating < 1 || parsedRating > 5) {
    return NextResponse.json({ error: "Rating must be an integer between 1 and 5." }, { status: 400 });
  }

  const parsedFeedback = typeof feedback === "string" ? feedback.trim() : undefined;
  const shouldReopen = Boolean(reopen);

  const updated = await rateTicket({
    ticketId: ticket.id,
    userId: user.id,
    rating: parsedRating,
    feedback: parsedFeedback,
    reopen: shouldReopen,
  });

  if (!updated) {
    return NextResponse.json({ error: "Could not update rating." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    rating: updated.rating,
    feedback: updated.feedback,
    status: updated.status,
    priority: updated.priority,
  });
}
