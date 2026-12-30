import "server-only";

import { emailBrandLockup } from "@/lib/email/email-brand";
import { resendConfigured } from "@/lib/email/resend-config";
import type { ResendPayload } from "@/lib/email/wallet-email-template";
import { logger } from "@/lib/platform/logger";
import { canonicalSiteUrl } from "@/lib/platform/net";

const C = {
  ink: "#241b3a",
  ink2: "#5b4f6b",
  ink3: "#8a7f97",
  lav: "#8266C9",
  lavLight: "#b49ce7",
  cream: "#faf7f1",
  card: "#fffdfa",
  line: "#e7e0ee",
  gold: "#c8a24a",
  emerald: "#059669",
};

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

export type TranscriptMessage = {
  role: "customer" | "assistant" | "admin" | "system" | string;
  body: string;
  createdAt: Date | string;
};

export type SupportTranscriptEmailInput = {
  ticketId: string;
  subject?: string;
  ticketSubject?: string;
  recipient?: string;
  userEmail?: string;
  sender?: string;
  name?: string;
  userName?: string;
  status?: string;
  messages: TranscriptMessage[];
  resolvedAt?: Date | string | null;
  rating?: number | null;
  currentRating?: number | null;
};

export function makeSupportTranscriptEmail(input: SupportTranscriptEmailInput): ResendPayload {
  const recipient = (input.recipient || input.userEmail || "").trim();
  const name = clip(input.name || input.userName || "Customer", 80) || "there";
  const subject = clip(input.subject || input.ticketSubject || "Support request", 120) || "Support request";
  const sender = (input.sender || configuredFromEmail()).trim();
  const rating = input.rating ?? input.currentRating;

  if (
    !input.ticketId ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient) ||
    recipient.length > 200 ||
    !sender ||
    sender.length > 255 ||
    /[\r\n]/.test(sender)
  ) {
    throw new Error("Invalid notification data");
  }

  const siteUrl = canonicalSiteUrl();
  const ticketUrl = `${siteUrl}/dashboard/support/${input.ticketId}`;
  const emailSubject = `Chat transcript: ${subject} — PryvaLogs Support`;
  const preheader = `Your support conversation transcript and feedback survey for ticket ${input.ticketId.slice(0, 8)}.`;

  const formattedMessages = input.messages.map((msg) => {
    const isCustomer = msg.role === "customer";
    const isAssistant = msg.role === "assistant";
    const senderName = isCustomer ? "You" : isAssistant ? "PryvaLogs Assistant" : "PryvaLogs Support Team";
    const date = new Date(msg.createdAt);
    const timeStr = Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return { isCustomer, isAssistant, senderName, timeStr, body: msg.body };
  });

  const textLines: string[] = [
    `PryvaLogs Support Chat Transcript`,
    `Subject: ${subject}`,
    `Reference: ${input.ticketId}`,
    ``,
    `Hi ${name},`,
    `Here is a full transcript of your conversation with PryvaLogs support.`,
    ``,
    `--- CONVERSATION TRANSCRIPT ---`,
    ``,
  ];

  for (const msg of formattedMessages) {
    textLines.push(`[${msg.timeStr}] ${msg.senderName}:`);
    textLines.push(msg.body);
    textLines.push(``);
  }

  textLines.push(
    `--- HOW WAS YOUR SUPPORT EXPERIENCE? ---`,
    `Please rate your experience (1 to 5 stars):`,
    `1 Star (Poor): ${ticketUrl}?rate=1`,
    `2 Stars (Fair): ${ticketUrl}?rate=2`,
    `3 Stars (Good): ${ticketUrl}?rate=3`,
    `4 Stars (Very Good): ${ticketUrl}?rate=4`,
    `5 Stars (Excellent): ${ticketUrl}?rate=5`,
    ``,
    `View this conversation online: ${ticketUrl}`,
    `PryvaLogs Technologies · Lagos, Nigeria`,
  );

  const text = textLines.join("\n");

  const transcriptHtml = formattedMessages
    .map((msg) => {
      const bubbleBg = msg.isCustomer ? "#241b3a" : msg.isAssistant ? "#f5f0ff" : "#ffffff";
      const textColor = msg.isCustomer ? "#ffffff" : "#241b3a";
      const metaColor = msg.isCustomer ? "rgba(255,255,255,0.7)" : "#8a7f97";
      const border = msg.isCustomer ? "none" : msg.isAssistant ? "1px solid #e2d7f8" : "1px solid #e7e0ee";
      const align = msg.isCustomer ? "right" : "left";

      return `<div style="margin-bottom:14px;text-align:${align};">
        <div style="display:inline-block;max-width:85%;text-align:left;background:${bubbleBg};border:${border};border-radius:16px;padding:12px 16px;box-shadow:0 2px 6px rgba(0,0,0,0.04);">
          <div style="font-family:'DM Sans',-apple-system,sans-serif;font-size:11px;font-weight:700;color:${metaColor};margin-bottom:4px;">
            ${esc(msg.senderName)} · ${esc(msg.timeStr)}
          </div>
          <div style="font-family:'DM Sans',-apple-system,sans-serif;font-size:13px;line-height:1.6;color:${textColor};white-space:pre-wrap;">
            ${esc(msg.body)}
          </div>
        </div>
      </div>`;
    })
    .join("\n");

  const starsHtml = [1, 2, 3, 4, 5]
    .map(
      (star) =>
        `<a href="${esc(ticketUrl)}?rate=${star}" style="display:inline-block;margin:0 4px;font-size:24px;text-decoration:none;color:#c8a24a;line-height:1;" title="${star} Star${star > 1 ? "s" : ""}">★</a>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=DM+Sans:wght@400;500;700&family=Manrope:wght@700;800&display=swap">
<style>@media only screen and (max-width:620px){.shell{width:100% !important;} .pad{padding-left:8px !important;padding-right:8px !important;}}</style>
</head>
<body style="margin:0;padding:0;background:${C.cream};font-family:'Plus Jakarta Sans','DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;font-size:1px;line-height:1px;color:${C.cream};">${esc(preheader)}&#847;&zwnj; &#847;&zwnj; &#847;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;background:linear-gradient(180deg,#f4efe6 0%,#faf7f1 45%,#f6f2ec 100%);">
<tr><td align="center" style="padding:34px 14px 10px;">

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="shell" style="width:100%;max-width:600px;table-layout:fixed;">
  <tr><td class="pad" style="padding:0 8px 20px;">
    ${emailBrandLockup(siteUrl)}
  </td></tr>

  <tr><td class="pad" style="padding:0 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:26px;background:linear-gradient(155deg,#3a2b63 0%,#241b3a 52%,#4b3480 100%);box-shadow:0 30px 55px -24px rgba(30,20,55,0.8),inset 0 1px 0 rgba(255,255,255,0.22);">
      <tr><td style="padding:30px 26px 26px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="border-radius:999px;background:linear-gradient(160deg,rgba(5,150,105,0.4),rgba(5,150,105,0.2));border:1px solid rgba(5,150,105,0.6);padding:6px 12px;font-family:'DM Sans',-apple-system,sans-serif;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#d1fae5;">Resolved & Saved</td>
        </tr></table>
        <h1 style="margin:14px 0 6px;font-family:'Manrope',-apple-system,sans-serif;font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-0.8px;color:#ffffff;">Support chat transcript</h1>
        <p style="margin:0;font-family:'DM Sans',-apple-system,sans-serif;font-size:14px;line-height:1.6;color:#d9cff0;">${esc(subject)}</p>
      </td></tr>
    </table>
  </td></tr>

  <!-- STAR RATING CARD -->
  <tr><td class="pad" style="padding:20px 8px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:20px;background:#ffffff;border:1px solid #e7e0ee;box-shadow:0 12px 28px -18px rgba(45,30,80,0.35);text-align:center;">
      <tr><td style="padding:22px 20px;">
        <p style="margin:0 0 6px;font-family:'Manrope',-apple-system,sans-serif;font-size:16px;font-weight:800;color:${C.ink};">How was your support experience?</p>
        <p style="margin:0 0 14px;font-family:'DM Sans',-apple-system,sans-serif;font-size:13px;color:${C.ink2};">Tap a star to rate the quality of help you received:</p>
        <div style="margin:0 auto;padding:4px 0;">
          ${starsHtml}
        </div>
      </td></tr>
    </table>
  </td></tr>

  <!-- TRANSCRIPT LOG -->
  <tr><td class="pad" style="padding:20px 8px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:24px;background:#fbf9f6;border:1px solid #eae3f1;box-shadow:0 16px 32px -20px rgba(45,30,80,0.4);">
      <tr><td style="padding:24px 20px 10px;">
        <p style="margin:0 0 16px;font-family:'Manrope',-apple-system,sans-serif;font-size:15px;font-weight:800;color:${C.ink};">Conversation history</p>
        ${transcriptHtml}
      </td></tr>
    </table>
  </td></tr>

  <!-- CTA BUTTON -->
  <tr><td align="center" class="pad" style="padding:24px 8px 0;">
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr>
      <td style="border-radius:14px;background:linear-gradient(135deg,#8266C9 0%,#6f52b8 55%,#9a7ee0 100%);box-shadow:0 14px 26px -10px rgba(60,40,110,0.75);">
        <a href="${esc(ticketUrl)}" style="display:inline-block;padding:14px 26px;font-family:'DM Sans',-apple-system,sans-serif;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">Open conversation in dashboard</a>
      </td>
    </tr></table>
  </td></tr>

  <tr><td align="center" style="padding:28px 24px 36px;font-family:'Plus Jakarta Sans','DM Sans',-apple-system,sans-serif;font-size:12px;line-height:1.7;color:${C.ink3};">
    PryvaLogs Technologies · Lagos, Nigeria<br>&#169; ${new Date().getFullYear()} PryvaLogs Technologies
  </td></tr>
</table>

</td></tr></table>
</body></html>`;

  return {
    from: sender,
    to: [recipient],
    subject: emailSubject,
    text,
    html,
  };
}

/** Dispatches the transcript email via Resend if configured. */
export async function sendSupportTranscriptEmail(
  input: SupportTranscriptEmailInput,
): Promise<{ success: boolean; error?: string }> {
  if (!resendConfigured()) {
    logger.warn("Support transcript email skipped: Resend is not configured");
    return { success: false, error: "Resend is not configured" };
  }
  try {
    const payload = makeSupportTranscriptEmail(input);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      logger.error("Failed to send support transcript email", { status: response.status, ticketId: input.ticketId });
      return { success: false, error: `Resend status ${response.status}` };
    }
    const recipient = input.recipient || input.userEmail;
    logger.info("Support transcript email sent successfully", { ticketId: input.ticketId, recipient });
    return { success: true };
  } catch (error) {
    logger.error("Support transcript email dispatch error", { error, ticketId: input.ticketId });
    return { success: false, error: error instanceof Error ? error.message : "Dispatch error" };
  }
}
