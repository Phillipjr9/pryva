import { NextRequest, NextResponse } from "next/server";

import {
  confirmEmailVerification,
  rateLimitEmailVerification,
} from "@/lib/identity/email-verification";
import { scheduleOnboardingEmails } from "@/lib/email/onboarding-emails";
import { scheduleVerifiedSignupAlert } from "@/lib/email/signup-alert";
import { isSameOriginMutation } from "@/lib/platform/net";
import { readJsonWithLimit, RequestBodyTooLargeError } from "@/lib/platform/request-body";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token");
    if (!token) {
      return NextResponse.redirect(new URL("/verify-email", request.url));
    }

    const result = await confirmEmailVerification(token);
    if (result.ok) {
      scheduleOnboardingEmails(result.userId);
      if (result.firstVerification) scheduleVerifiedSignupAlert(result.userId);
      return NextResponse.redirect(new URL("/verify-email?confirmed=1", request.url));
    }

    return NextResponse.redirect(
      new URL(`/verify-email?token=${encodeURIComponent(token)}`, request.url),
    );
  } catch (error) {
    console.error("[auth] verification confirm GET failed", error);
    return NextResponse.redirect(new URL("/verify-email", request.url));
  }
}

/**
 * Redeem a confirmation token. Deliberately unauthenticated: the link arrives by
 * email and may be opened in a browser with no session, so requiring one would
 * make the email useless on any device other than the one that signed up.
 *
 * The token is the credential. It is 256 bits, single use, hashed at rest, and
 * expires in 24 hours.
 */
export async function POST(request: NextRequest) {
  try {
    if (!isSameOriginMutation(request)) {
      return NextResponse.json({ error: "Cross-origin request denied" }, { status: 403 });
    }

    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const throttle = await rateLimitEmailVerification(`verify-confirm:${ip}`);
    if (throttle.unavailable) {
      return NextResponse.json(
        { error: "Temporarily unavailable. Try again shortly." },
        { status: 503 },
      );
    }
    if (!throttle.allowed) {
      return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
    }

    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
      return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
    }

    let body: unknown;
    try {
      body = await readJsonWithLimit(request, 8_192);
    } catch (error) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: error instanceof RequestBodyTooLargeError ? 413 : 400 },
      );
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const { token } = body as { token?: unknown };
    if (typeof token !== "string") {
      return NextResponse.json({ error: "Token required" }, { status: 400 });
    }

    const result = await confirmEmailVerification(token);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    /*
     * The receipt and the welcome are sent after the response, never before it.
     *
     * This route is a page render's fetch: the customer is watching a spinner,
     * and a provider that takes six seconds would show them a spinner for six
     * seconds after the work was already done. `after` runs the send once the
     * response is on the wire, and the sender swallows its own failures, so a
     * mail outage cannot turn a successful verification into an error the
     * customer retries -- which would fail anyway, because the token is spent.
     *
     * Exactly-once is the database's job, not this call's: the unique index on
     * `(user_id, kind)` means the resend route reaching the same moment cannot
     * produce a second copy. See `@/lib/onboarding-emails`.
     */
    scheduleOnboardingEmails(result.userId);

    // The operator hears about a customer here, at the click that proves the
    // address is real -- not at signup, where most submissions were bots and
    // every one of them mailed the owner's inbox. Only the first verification
    // counts; a stray second token must not announce the same customer twice.
    if (result.firstVerification) scheduleVerifiedSignupAlert(result.userId);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[auth] verification confirm failed", error);
    return NextResponse.json(
      { error: "Could not confirm that link. Try again shortly." },
      { status: 500 },
    );
  }
}
