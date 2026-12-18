import { timingSafeEqual } from "node:crypto";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";
import { createRateLimiter } from "@/lib/platform/rate-limit";
import { sweepPendingNumberCodes } from "@/lib/services/numbers/number-code-sync";
import { processAutoRefunds } from "@/lib/services/auto-refund";

export const maxDuration = 60;
const budget = createRateLimiter({ windowMs: 90_000, maxRequests: 1 });

export async function POST(request: Request) {
  const secret = process.env.OTP_SWEEP_SECRET?.trim();
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret || secret.length < 32 || supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
    return Response.json({ ok: false }, { status: 401 });
  }
  if (process.env.VERCEL_ENV !== "production" || isPreviewDatabase()) {
    return Response.json({ ok: false }, { status: 503 });
  }
  try {
    const gate = await budget("cron:otp:v1");
    if (gate.unavailable || !gate.allowed) return Response.json({ ok: false }, { status: gate.unavailable ? 503 : 429 });
    // Each queue has its own eligibility window. Refunds always do their own
    // final delivery read. Reserve time for a read and a possible cancellation.
    const deadline = Date.now() + 14_000;
    const [codes, refunds] = await Promise.all([
      sweepPendingNumberCodes(10, deadline),
      process.env.OTP_SWEEP_REFUNDS === "true" ? processAutoRefunds(5, deadline) : null,
    ]);
    return Response.json({ ok: true, codes, refunds });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
