import { emailBrandLockup } from "./email-brand";
import type { ResendPayload } from "./wallet-email-template";

export function expiryTemplate(term: { service: string; seconds: number }, orderId: string, recipient: string, from: string, site: string): ResendPayload {
  const service = term.service === "numbers" ? "Virtual number rental" : term.service === "esim" ? "eSIM plan" : term.service === "proxies" ? "Next active proxy slot" : "Rental";
  const end = new Date(term.seconds * 1000);
  const timeZone = "Africa/Lagos";
  const day = end.toLocaleDateString("en-GB", { timeZone, day: "numeric", month: "long", year: "numeric" });
  const time = end.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const link = `${site}/dashboard/orders/${encodeURIComponent(orderId)}#renewal`;
  const subject = `${service} expires on ${day}`;
  const detail = `${service} expires on ${day} at ${time} WAT (Lagos time, UTC+1).`;
  const note = "There’s no automatic renewal or wallet charge. Buying a new plan won’t extend this service.";
  const intro = "Sign in to review your service and see available plans before it ends.";
  return { from, to: [recipient], subject, text: `${detail}\n\n${intro}\n\nManage service: ${link}\n\n${note}`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:#f6f4fa;color:#29223a;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${detail}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#ffffff;border:1px solid #e7e1ef;border-radius:22px">
<tr><td style="padding:28px 7% 22px;border-bottom:1px solid #eeeaf4">${emailBrandLockup(site)}</td></tr>
<tr><td style="padding:30px 7% 26px">
<div style="font-size:11px;font-weight:bold;letter-spacing:1.6px;color:#7046b6">EXPIRY REMINDER</div>
<h1 style="font-size:28px;line-height:34px;letter-spacing:-.8px;margin:10px 0 22px">Your service is ending soon</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efff;border-radius:16px"><tr>
<td width="62" valign="middle" style="padding:20px 0 20px 5%">
<table role="presentation" width="62" cellpadding="0" cellspacing="0" style="background:white;border-radius:10px"><tr><td align="center" style="border-radius:10px 10px 0 0;background:#6842ae;color:white;padding:5px;font:bold 12px Arial;letter-spacing:1px">${end.toLocaleDateString("en-US", { timeZone, month: "short" }).toUpperCase()}</td></tr><tr><td align="center" style="font:bold 26px Arial;padding:6px 0;color:#392363">${end.toLocaleDateString("en-GB", { timeZone, day: "numeric" })}</td></tr></table></td>
<td style="padding:20px 5%;font-size:14px;line-height:21px;color:#554575">${service}<div style="font-size:19px;line-height:25px;font-weight:bold;color:#302049;margin:3px 0">${day}</div>${time} WAT · Lagos time</td></tr></table>
<p style="font-size:16px;line-height:25px;color:#514b60;margin:22px 0">${intro}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#643bab" style="border-radius:12px"><a href="${link}" style="display:block;padding:16px 12px;color:white;text-decoration:none;font:bold 16px Arial">Manage service</a></td></tr></table>
<p style="font-size:14px;line-height:21px;color:#665e75;margin:20px 0 0">${note}</p></td></tr></table>
<p style="color:#71687f;font-size:12px;line-height:18px;margin:20px auto 0">Pryva · Service notifications<br>Never share your password or verification codes.</p>
</td></tr></table></body></html>` };
}
