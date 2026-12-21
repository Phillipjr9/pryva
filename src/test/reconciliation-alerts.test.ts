import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { notifyReconciliation } from "@/lib/admin/reconciliation-alerts";
const m = vi.hoisted(() => ({ issues: vi.fn(), balances: vi.fn(), send: vi.fn(), overdue: vi.fn() }));
vi.mock("@/lib/payments/daily-reconciliation", () => ({ transactionExceptions:m.issues, ledgerBreaks:m.balances, lagosDay:()=>"2026-12-16" }));
vi.mock("@/lib/admin/overdue-number-monitor", () => ({ overdueNumberCount: m.overdue }));
vi.mock("@/lib/platform/demo-policy", () => ({ isPreviewDatabase:()=>false }));
beforeEach(() => {
  vi.stubEnv("VERCEL_ENV","production"); vi.stubEnv("RESEND_API_KEY","fixture"); vi.stubEnv("RESEND_FROM_EMAIL","alerts@example.org");
  vi.stubEnv("ADMIN_EMAILS","admin@example.org"); vi.stubEnv("RECONCILIATION_ALERT_EMAIL","");
  vi.stubGlobal("fetch",m.send); m.issues.mockResolvedValue([]); m.balances.mockResolvedValue([]); m.overdue.mockResolvedValue(0);
});
afterEach(() => {vi.unstubAllGlobals();vi.unstubAllEnvs();vi.resetAllMocks();});
it("does not email for clear reports or previews",async()=>{
  expect(await notifyReconciliation()).toBe("clear");
  vi.stubEnv("VERCEL_ENV","preview"); expect(await notifyReconciliation()).toBe("disabled");
  expect(m.issues).toHaveBeenCalledTimes(1); expect(m.send).not.toHaveBeenCalled();
});
it("sends counts without identifiers and uses a stable daily retry key",async()=>{
  m.issues.mockResolvedValue([{priority:1,reference:"SECRET"}]);m.balances.mockResolvedValue([{email:"private@example.org"}]);
  m.send.mockResolvedValue({ok:true});expect(await notifyReconciliation()).toBe("accepted");
  const request=m.send.mock.calls[0][1];expect(request.headers["Idempotency-Key"]).toBe("pryva-reconciliation-2026-12-16");
  expect(JSON.parse(request.body).to).toEqual(["admin@example.org"]);
  expect(request.body).toContain("Transaction mismatches: 1");expect(request.body).not.toMatch(/private@|SECRET/);
});
it("reports missing configuration and mail rejection",async()=>{
  m.balances.mockResolvedValue([{}]);vi.stubEnv("ADMIN_EMAILS","");expect(await notifyReconciliation()).toBe("unconfigured");
  vi.stubEnv("RECONCILIATION_ALERT_EMAIL","ops@example.org");m.send.mockResolvedValue({ok:false});
  expect(await notifyReconciliation()).toBe("rejected");expect(JSON.parse(m.send.mock.calls[0][1].body).to).toEqual(["ops@example.org"]);
});

it("alerts for overdue verification orders even when recent transaction checks are clear", async () => {
  m.overdue.mockResolvedValue(7); m.send.mockResolvedValue({ok:true});
  expect(await notifyReconciliation()).toBe("accepted");
  const body = JSON.parse(m.send.mock.calls[0][1].body);
  expect(body.text).toContain("without a recorded code: 7");
  expect(body.text).toContain("may include unpaid or held orders");
  expect(body.text).toContain("/admin/refunds");
});
it("does not report a clear review when the overdue check fails", async () => {
  m.overdue.mockRejectedValue(new Error("database unavailable"));
  await expect(notifyReconciliation()).rejects.toThrow("database unavailable");
  expect(m.send).not.toHaveBeenCalled();
});
