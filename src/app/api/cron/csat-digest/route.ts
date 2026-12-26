import { isVercelPreview } from "@/lib/platform/financial-environment";
import { NextRequest, NextResponse } from "next/server";
import { sendCsatDigestReport } from "@/lib/email/csat-digest-email";
import { logger } from "@/lib/platform/logger";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * POST /api/cron/csat-digest
 *
 * Sends a weekly or periodic CSAT customer satisfaction performance digest to
 * configured operator inboxes.
 */
export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    logger.warn("Unauthorized CSAT digest cron attempt");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (isVercelPreview()) {
    return NextResponse.json({ error: "Scheduled jobs are unavailable in preview" }, { status: 503 });
  }

  try {
    const url = request.nextUrl ?? new URL(request.url);
    const daysParam = url.searchParams.get("days");
    const days = daysParam && Number.isInteger(Number(daysParam)) ? Math.max(1, Math.min(30, Number(daysParam))) : 7;
    const result = await sendCsatDigestReport(days);
    return NextResponse.json(result);
  } catch (error) {
    logger.error("CSAT digest cron failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "CSAT digest failed" }, { status: 500 });
  }
}

/** Vercel Cron issues GET requests; treat it identically. */
export const GET = POST;
