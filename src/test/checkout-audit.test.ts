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
