import { afterEach, expect, it, vi } from "vitest";
import { checkoutAudit } from "@/lib/admin/checkout-audit";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("separates disabled routes from missing offers without disclosing keys or probing", () => {
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  vi.stubEnv("FOXRELOAD_API_KEY", "private-fixture");
  vi.stubEnv("FOXRELOAD_TOPUPS_ENABLED", "true");
  vi.stubEnv("FOXRELOAD_TOPUP_OFFERS", "[]");
  vi.stubEnv("FOXRELOAD_INTENT_SECRET", "");
  const audit = checkoutAudit(["source:bitcall", "rentals"]);
  const issues = (name: string) => audit.rows.find(r => r.name.includes(name))!.issues;
  expect(issues("Direct top-ups")).toEqual(expect.arrayContaining(["No valid approved offers", "Intent secret missing or invalid"]));
  expect(issues("Direct top-ups")).not.toContain("Sales flag off");
  expect(issues("Bitcall · eSIM")).toContain("Supplier paused");
  expect(issues("FoxReload · eSIM")).not.toContain("Supplier paused");
  expect(issues("rentals")).toContain("Service paused");
  expect(JSON.stringify(audit)).not.toContain("private-fixture");
  expect(network).not.toHaveBeenCalled();
});
it("flags inaccessible controls independently of provider settings", () => {
  expect(checkoutAudit(null).global.join(" ")).toContain("0049");
});

it("distinguishes missing, test and malformed OTP settings without exposing credentials", () => {
  vi.stubEnv("OTP_SALES_ROUTE", "bitcall");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("BITCALL_KEY_ID", "ak_test_private");
  vi.stubEnv("BITCALL_API_SECRET", "private-fixture");
  vi.stubEnv("BITCALL_API_URL", "https://invalid.example");
  const problems = () => checkoutAudit([]).rows.find(row => row.name.includes("SMS OTP"))!.issues;
  expect(problems()).toHaveLength(3);
  expect(problems().join(" ")).not.toContain("private");
  vi.stubEnv("BITCALL_KEY_ID", "ak_live_fixture");
  vi.stubEnv("BITCALL_API_SECRET", "a".repeat(128));
  vi.stubEnv("BITCALL_API_URL", "");
  expect(problems()).toEqual([]);
  vi.stubEnv("BITCALL_KEY_ID", "");
  expect(problems()).toEqual(["BITCALL_KEY_ID is missing"]);
});
