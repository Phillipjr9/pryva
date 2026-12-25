/** A summary-only operational alert; individual cases stay in the admin console. */
export function financialReviewTemplate(input: {
  day: string;
  balances: number;
  transactionMismatches: number;
  deliveryChecks: number;
  supplierReturns: number;
  overdueNumbers: number;
}) {
  const reconciliationUrl = "https://pryvalogs.com/admin/reconciliation";
  const refundsUrl = "https://pryvalogs.com/admin/refunds";
  const subject = "PryvaLogs · Financial review needed";
  const rows = [
    ["Wallet balance discrepancies", `${input.balances} (up to 25)`],
    ["Transaction mismatches", `${input.transactionMismatches}`],
    ["Delivery checks", `${input.deliveryChecks}`],
    ["Unconfirmed supplier returns", `${input.supplierReturns}`],
    ["Overdue single-verification orders without a recorded code", `${input.overdueNumbers}`],
  ];
  const note = "Overdue orders may include unpaid or held orders and unconfirmed delivery. Verify payment and delivery before taking action.";
  const scope = "Transaction checks cover the latest 2,000 orders and 2,000 completed deposits, up to 15 findings per category. Findings may overlap and do not prove a loss.";
  const text = [
    `PryvaLogs financial review · ${input.day} (Lagos)`, "",
    ...rows.map(([label, value]) => `${label}: ${value}`), "", note,
    `Review overdue verification orders: ${refundsUrl}`, "", scope,
    `Review the ledger before adjusting any wallet: ${reconciliationUrl}`,
  ].join("\n");
  const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const tableRows = rows.map(([label, value]) => `<tr><td style="padding:13px 0;border-bottom:1px solid #e9e4ef;font-size:14px;line-height:20px;color:#5b5368">${escape(label)}</td><td align="right" valign="top" style="padding:13px 0 13px 16px;border-bottom:1px solid #e9e4ef;font-size:14px;font-weight:700;color:#29223a;white-space:nowrap">${escape(value)}</td></tr>`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Financial review needed</title></head>
<body style="margin:0;padding:0;background:#f7f5fa;color:#29223a;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">A financial review is ready in your admin console.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f5fa"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px"><tr><td style="padding:0 6px 20px;font-size:26px;font-weight:700;letter-spacing:-1px"><span style="color:#29223a">Pryva</span><span style="color:#8266c9">Logs</span></td></tr>
<tr><td style="background:#fffdfa;border:1px solid #e6e0ed;border-radius:18px;padding:30px 6%">
<div style="font-size:11px;letter-spacing:1.5px;font-weight:700;color:#7956b7">ADMIN ALERT · FINANCIAL REVIEW</div>
<h1 style="font-size:25px;line-height:32px;letter-spacing:-.5px;margin:12px 0;color:#29223a">Financial review needed</h1>
<p style="font-size:14px;line-height:22px;color:#655c70;margin:0 0 22px">Daily summary for ${escape(input.day)} · Lagos time</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e9e4ef">${tableRows}</table>
<p style="margin:22px 0 0;padding:14px 16px;background:#fff7e8;border:1px solid #f1dfbd;border-radius:12px;color:#6c5025;font-size:13px;line-height:20px">${escape(note)}</p>
<p style="font-size:13px;line-height:20px;color:#655c70;margin:20px 0">${escape(scope)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="background:#6948a4;border-radius:10px"><a href="${reconciliationUrl}" style="display:block;padding:15px 12px;color:#fff;text-decoration:none;font-size:14px;font-weight:700">Review reconciliation</a></td></tr><tr><td height="10"></td></tr><tr><td align="center" style="border:1px solid #d8cce9;border-radius:10px"><a href="${refundsUrl}" style="display:block;padding:14px 12px;color:#654398;text-decoration:none;font-size:14px;font-weight:700">Review overdue orders</a></td></tr></table>
<p style="font-size:12px;line-height:19px;color:#776d80;margin:22px 0 0">Review the ledger before adjusting any wallet. Sign in to the admin console to see case details.</p>
</td></tr><tr><td align="center" style="padding:22px 12px;font-size:12px;line-height:18px;color:#81788a">PryvaLogs · Private administrative notification</td></tr></table>
</td></tr></table></body></html>`;
  return { subject, text, html };
}
