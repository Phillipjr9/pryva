import "server-only";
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
  const text = [
    `PryvaLogs financial review · ${day} (Lagos)`, "",
    `Wallet balance discrepancies: ${balances.length} (up to 25)`,
    `Transaction mismatches: ${count(1)}`,
    `Delivery checks: ${count(2)}`,
    `Unconfirmed supplier returns: ${count(3)}`,
    `Overdue single-verification orders without a recorded code: ${overdueNumbers}`, "",
    "Overdue orders may include unpaid or held orders and unconfirmed delivery. Verify payment and delivery before taking action.",
    "Review overdue verification orders: https://pryvalogs.com/admin/refunds", "",
    "Transaction checks cover the latest 2,000 orders and 2,000 completed deposits, up to 15 findings per category. Findings may overlap and do not prove a loss.",
    "Review the ledger before adjusting any wallet: https://pryvalogs.com/admin/reconciliation",
  ].join("\n");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`, "Content-Type": "application/json",
      "Idempotency-Key": `pryva-reconciliation-${day}` },
    body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL?.trim(), to, subject: "PryvaLogs · Financial review needed", text }),
  });
  return response.ok ? "accepted" : "rejected";
}
