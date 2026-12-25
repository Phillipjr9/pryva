import "server-only";
import { financialReviewTemplate } from "@/lib/email/financial-review-template";
import { fraudAlertRecipients } from "./fraud-alerts";
import { resendConfigured } from "@/lib/email/resend-config";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";
import { lagosDay, ledgerBreaks, transactionExceptions } from "@/lib/payments/daily-reconciliation";
import { overdueNumberCount } from "@/lib/admin/overdue-number-monitor";

/** Summary only. The authenticated console, not the email, holds case details. */
export async function notifyReconciliation() {
  if (process.env.VERCEL_ENV !== "production" || isPreviewDatabase()) return "disabled";
  const day = lagosDay();
  const [issues, balances, overdueNumbers] = await Promise.all([transactionExceptions(), ledgerBreaks(25), overdueNumberCount()]);
  if (!issues.length && !balances.length && !overdueNumbers) return "clear";
  const to = fraudAlertRecipients({ ...process.env, FRAUD_ALERT_EMAIL: process.env.RECONCILIATION_ALERT_EMAIL });
  if (!to.length || !resendConfigured()) return "unconfigured";
  const count = (priority: number) => issues.filter(row => row.priority === priority).length;
  const { subject, text, html } = financialReviewTemplate({
    day, balances: balances.length, transactionMismatches: count(1),
    deliveryChecks: count(2), supplierReturns: count(3), overdueNumbers,
  });
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`, "Content-Type": "application/json",
      "Idempotency-Key": `pryva-reconciliation-${day}` },
    body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL?.trim(), to, subject, text, html }),
  });
  return response.ok ? "accepted" : "rejected";
}
