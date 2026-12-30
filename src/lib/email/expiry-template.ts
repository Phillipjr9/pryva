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
  return {
    from,
    to: [recipient],
    subject,
    text: `${detail}\n\n${intro}\n\nManage service: ${link}\n\n${note}`,
    html: `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${subject}</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap">
  <style>
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; }
      .email-padding { padding-left: 20px !important; padding-right: 20px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#faf7f1;font-family:'Plus Jakarta Sans','DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;font-size:1px;line-height:1px;color:#faf7f1;">${detail}&#847;&zwnj; &#847;&zwnj; &#847;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#faf7f1;">
    <tr>
      <td align="center" style="padding:34px 16px 0;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;" class="email-container">
          <tr>
            <td style="padding:0 0 22px;">
              ${emailBrandLockup(site)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:0 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;" class="email-container">
          <tr>
            <td style="background-color:#fffdf9;border:1px solid #e7e0ee;border-radius:18px;overflow:hidden;box-shadow:0 22px 48px -30px rgba(45,30,80,.55);">
              <div style="height:5px;line-height:5px;font-size:0;background-color:#8266C9;background-image:linear-gradient(90deg,#8266C9,#B49CE7);"> </div>
              <div style="padding:32px 36px 30px;" class="email-padding">
                <div style="margin:0 0 12px;font-family:'DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#8266C9;">Expiry Reminder</div>
                <h1 style="margin:0 0 14px;font-family:'Manrope',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:27px;line-height:1.16;font-weight:700;letter-spacing:-.6px;color:#29223a;">Your service is ending soon</h1>
                
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 18px;background:#f8f5ee;border:1px solid #eae5da;border-radius:14px;">
                  <tr>
                    <td width="68" valign="middle" style="padding:18px 0 18px 18px;">
                      <table role="presentation" width="68" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e2d9ee;border-radius:12px;overflow:hidden;">
                        <tr>
                          <td align="center" style="background:linear-gradient(135deg,#8266C9,#6f52b8);color:#ffffff;padding:6px 0;font-family:'Manrope',sans-serif;font-weight:700;font-size:11px;letter-spacing:1px;text-transform:uppercase;">
                            ${end.toLocaleDateString("en-US", { timeZone, month: "short" }).toUpperCase()}
                          </td>
                        </tr>
                        <tr>
                          <td align="center" style="font-family:'Manrope',sans-serif;font-weight:800;font-size:24px;line-height:1.2;padding:8px 0;color:#29223a;">
                            ${end.toLocaleDateString("en-GB", { timeZone, day: "numeric" })}
                          </td>
                        </tr>
                      </table>
                    </td>
                    <td style="padding:18px 20px;font-family:'DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:13.5px;line-height:1.5;color:#6b5f74;">
                      <div style="font-size:12px;font-weight:600;letter-spacing:0.5px;text-transform:uppercase;color:#8266C9;">${service}</div>
                      <div style="font-family:'Manrope',sans-serif;font-size:18px;line-height:1.3;font-weight:700;color:#29223a;margin:3px 0 2px;">${day}</div>
                      <div style="font-size:12.5px;color:#8a7f97;">${time} WAT · Lagos time (UTC+1)</div>
                    </td>
                  </tr>
                </table>

                <p style="margin:0 0 20px;font-family:'DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:#29223a;">${intro}</p>

                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 18px;">
                  <tr>
                    <td align="center" style="border-radius:12px;background:#29223a;">
                      <a href="${link}" style="display:inline-block;padding:14px 28px;border-radius:12px;background:#29223a;font-family:'DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;white-space:nowrap;">Manage service  &#8594;</a>
                    </td>
                  </tr>
                </table>

                <p style="margin:16px 0 0;padding:12px 16px;border-radius:10px;background:#f8f5ee;border:1px solid #eae5da;font-family:'DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#6b5f74;">${note}</p>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:0 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;" class="email-container">
          <tr>
            <td align="center" style="padding:30px 24px 36px;font-family:'Plus Jakarta Sans','DM Sans',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:#6b5f74;">
              Questions? Visit the
              <a href="${site}/help" style="color:#8266C9;font-weight:600;text-decoration:none;">help center</a>
              or <a href="${site}/contact" style="color:#8266C9;font-weight:600;text-decoration:none;">contact support</a>.
              <br><br>
              This is a transactional message about activity involving PryvaLogs.
              <br><br>
              PryvaLogs Technologies &#183; Lagos, Nigeria
              <br><br>
              &#169; ${new Date().getFullYear()} PryvaLogs Technologies
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  };
}
