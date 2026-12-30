import "server-only";

import { and, desc, gte, isNotNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { supportTickets } from "@/db/schema";
import { emailBrandLockup } from "@/lib/email/email-brand";
import { resendConfigured } from "@/lib/email/resend-config";
import { supportAlertRecipients } from "@/lib/email/contact-message-email";
import type { ResendPayload } from "@/lib/email/wallet-email-template";
import { logger } from "@/lib/platform/logger";
import { canonicalSiteUrl } from "@/lib/platform/net";
import { readJsonWithLimit } from "@/lib/platform/request-body";

const EMAIL_TIMEOUT_MS = 8_000;

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function clip(value: string, max: number): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function configuredFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || "PryvaLogs Support <support@pryvalogs.com>";
}

export type CsatReviewItem = {
  ticketId: string;
  subject: string;
  rating: number;
  feedback?: string | null;
  createdAt: Date | string;
};

export type CsatDigestInput = {
  periodDays: number;
  totalRatings: number;
  csatAverage: number;
  positiveRatings: number;
  lowRatings: number;
  reviews: CsatReviewItem[];
  recipients?: string[];
  sender?: string;
};

export function makeCsatDigestEmail(input: CsatDigestInput): ResendPayload {
  const recipients = input.recipients && input.recipients.length > 0 ? input.recipients : supportAlertRecipients();
  const sender = (input.sender || configuredFromEmail()).trim();
  const siteUrl = canonicalSiteUrl();
  const positivePct = input.totalRatings > 0 ? Math.round((input.positiveRatings / input.totalRatings) * 100) : 0;
  const periodLabel = input.periodDays === 1 ? "Last 24 Hours" : `Last ${input.periodDays} Days`;

  const starEmoji = (count: number) => "★".repeat(Math.max(1, Math.min(5, count)));

  const lowRatingReviews = input.reviews.filter((r) => r.rating <= 2);

  const reviewRowsHtml = lowRatingReviews.length > 0
    ? lowRatingReviews
        .slice(0, 10)
        .map(
          (r) => `
      <tr style="border-bottom: 1px solid #f1ecf7;">
        <td style="padding: 12px 8px; font-family: 'DM Sans', -apple-system, sans-serif; font-size: 13px; color: #241b3a;">
          <div style="font-weight: 600; color: #b91c1c;">${starEmoji(r.rating)} (${r.rating}/5)</div>
          <div style="color: #5b4f6b; margin-top: 2px;">${esc(clip(r.subject, 80))}</div>
          ${r.feedback ? `<div style="font-style: italic; color: #374151; background: #fffdfa; border: 1px solid #fee2e2; border-radius: 6px; padding: 6px 8px; margin-top: 6px;">“${esc(clip(r.feedback, 200))}”</div>` : ""}
        </td>
        <td style="padding: 12px 8px; font-family: 'DM Sans', -apple-system, sans-serif; font-size: 12px; color: #8a7f97; text-align: right; vertical-align: top; white-space: nowrap;">
          <a href="${siteUrl}/admin/support/${r.ticketId}" style="color: #8266C9; font-weight: 600; text-decoration: none;">View ticket &rarr;</a>
        </td>
      </tr>`,
        )
        .join("")
    : `
      <tr>
        <td colspan="2" style="padding: 16px 8px; font-family: 'DM Sans', -apple-system, sans-serif; font-size: 13px; color: #059669; text-align: center; background: #f0fdf4; border-radius: 8px;">
          🎉 No low ratings reported in this period!
        </td>
      </tr>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CSAT Support Performance Digest</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap">
</head>
<body style="margin: 0; padding: 0; background-color: #faf7f1; font-family: 'Plus Jakarta Sans', 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #faf7f1; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border: 1px solid #e7e0ee; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(36,27,58,0.04);">
          <!-- Header -->
          <tr>
            <td style="padding: 28px 32px 20px; background-color: #ffffff; border-bottom: 1px solid #f3eff8;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>${emailBrandLockup(siteUrl)}</td>
                  <td align="right" style="font-family: 'DM Sans', -apple-system, sans-serif; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #8266C9;">
                    Operator Digest
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Summary Hero -->
          <tr>
            <td style="padding: 24px 32px 16px;">
              <h1 style="margin: 0 0 6px; font-size: 20px; font-weight: 700; color: #241b3a; letter-spacing: -0.02em;">
                Support Satisfaction (CSAT) Summary
              </h1>
              <p style="margin: 0; font-size: 13px; color: #5b4f6b; line-height: 1.5;">
                Quality and customer satisfaction review overview for <strong>${esc(periodLabel)}</strong>.
              </p>
            </td>
          </tr>

          <!-- Stat Cards Grid -->
          <tr>
            <td style="padding: 0 32px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td width="32%" style="background: #faf7fd; border: 1px solid #e9d5ff; border-radius: 12px; padding: 14px 10px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 800; color: #6b21a8;">★ ${input.csatAverage.toFixed(1)}</div>
                    <div style="font-size: 11px; font-weight: 600; color: #7e22ce; text-transform: uppercase; margin-top: 2px;">Avg CSAT</div>
                  </td>
                  <td width="2%"></td>
                  <td width="32%" style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 14px 10px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 800; color: #15803d;">${positivePct}%</div>
                    <div style="font-size: 11px; font-weight: 600; color: #166534; text-transform: uppercase; margin-top: 2px;">Satisfied (4-5★)</div>
                  </td>
                  <td width="2%"></td>
                  <td width="32%" style="background: ${input.lowRatings > 0 ? "#fef2f2" : "#f8fafc"}; border: 1px solid ${input.lowRatings > 0 ? "#fecaca" : "#e2e8f0"}; border-radius: 12px; padding: 14px 10px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 800; color: ${input.lowRatings > 0 ? "#b91c1c" : "#475569"};">${input.lowRatings}</div>
                    <div style="font-size: 11px; font-weight: 600; color: ${input.lowRatings > 0 ? "#991b1b" : "#64748b"}; text-transform: uppercase; margin-top: 2px;">Needs Review (1-2★)</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Table of low reviews -->
          <tr>
            <td style="padding: 0 32px 24px;">
              <div style="font-size: 14px; font-weight: 700; color: #241b3a; margin-bottom: 10px;">
                Low Rating Alerts & Quality Reviews (${lowRatingReviews.length})
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse: collapse;">
                ${reviewRowsHtml}
              </table>
            </td>
          </tr>

          <!-- CTA Button -->
          <tr>
            <td style="padding: 0 32px 32px; text-align: center;">
              <a href="${siteUrl}/admin/support?rating=low" style="display: inline-block; background-color: #241b3a; color: #ffffff; padding: 12px 24px; border-radius: 12px; font-size: 13px; font-weight: 600; text-decoration: none;">
                Open Admin Support Console &rarr;
              </a>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px; background-color: #faf7f1; border-top: 1px solid #e7e0ee; font-size: 11px; color: #8a7f97; text-align: center; line-height: 1.6;">
              Pryva Logs Support Operations &bull; Automated Internal Performance Digest
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `Support CSAT Performance Digest (${periodLabel})
Average CSAT: ${input.csatAverage.toFixed(1)} / 5.0
Total Reviews: ${input.totalRatings}
Satisfied (4-5★): ${input.positiveRatings} (${positivePct}%)
Low Ratings (1-2★): ${input.lowRatings}

${lowRatingReviews.length > 0 ? `Flagged Reviews:\n` + lowRatingReviews.map((r) => `- [${r.rating}★] ${r.subject}${r.feedback ? `\n  "${r.feedback}"` : ""}\n  Ticket: ${siteUrl}/admin/support/${r.ticketId}`).join("\n\n") : "No low ratings reported in this period."}

Console: ${siteUrl}/admin/support?rating=low`;

  return {
    from: sender,
    to: recipients,
    subject: `Support CSAT Digest: ${input.csatAverage.toFixed(1)}★ avg (${input.totalRatings} reviews, ${input.lowRatings} alerts)`,
    html,
    text,
  };
}

export async function sendCsatDigestReport(days = 7): Promise<{
  ok: boolean;
  sent: boolean;
  recipientCount: number;
  totalRatings: number;
  csatAverage: number;
  lowRatings: number;
}> {
  const recipients = supportAlertRecipients();
  if (!resendConfigured() || recipients.length === 0) {
    logger.warn("CSAT digest email skipped: no configured operator inbox or Resend key");
    return { ok: true, sent: false, recipientCount: 0, totalRatings: 0, csatAverage: 0, lowRatings: 0 };
  }

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const ratedTickets = await db
    .select({
      id: supportTickets.id,
      subject: supportTickets.subject,
      rating: supportTickets.rating,
      feedback: supportTickets.feedback,
      createdAt: supportTickets.createdAt,
    })
    .from(supportTickets)
    .where(and(isNotNull(supportTickets.rating), gte(supportTickets.lastActivityAt, since)))
    .orderBy(desc(supportTickets.lastActivityAt))
    .limit(100);

  const totalRatings = ratedTickets.length;
  if (totalRatings === 0) {
    logger.info("CSAT digest skipped: 0 ratings in window", { days });
    return { ok: true, sent: false, recipientCount: recipients.length, totalRatings: 0, csatAverage: 0, lowRatings: 0 };
  }

  const ratingsSum = ratedTickets.reduce((sum, t) => sum + (t.rating ?? 0), 0);
  const csatAverage = totalRatings > 0 ? Number((ratingsSum / totalRatings).toFixed(1)) : 0;
  const positiveRatings = ratedTickets.filter((t) => (t.rating ?? 0) >= 4).length;
  const lowRatings = ratedTickets.filter((t) => (t.rating ?? 0) <= 2).length;

  const payload = makeCsatDigestEmail({
    periodDays: days,
    totalRatings,
    csatAverage,
    positiveRatings,
    lowRatings,
    reviews: ratedTickets.map((t) => ({
      ticketId: t.id,
      subject: t.subject,
      rating: t.rating ?? 0,
      feedback: t.feedback,
      createdAt: t.createdAt,
    })),
    recipients,
  });

  const apiKey = process.env.RESEND_API_KEY!.trim();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errorBody = (await readJsonWithLimit(res, 1024).catch(() => null)) as { message?: string } | null;
    logger.error("Resend API refused CSAT digest", { status: res.status, error: errorBody });
    return { ok: false, sent: false, recipientCount: recipients.length, totalRatings, csatAverage, lowRatings };
  }

  logger.info("CSAT digest email sent successfully", {
    recipientCount: recipients.length,
    totalRatings,
    csatAverage,
    lowRatings,
  });

  return { ok: true, sent: true, recipientCount: recipients.length, totalRatings, csatAverage, lowRatings };
}
