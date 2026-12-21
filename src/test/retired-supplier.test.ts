import { expect, it } from "vitest";
import { blocked, controlList, validSwitches } from "@/lib/services/sales-controls";
import { hiddenServices } from "@/lib/services/visibility";

it("accepts historical controls without allowing discontinued sales", () => {
  const flags = ["show:data", "show:games", "show:gift-cards", "show:topups", "show:subscriptions", "show:prepaid", "source:foxreload"];
  expect(validSwitches(flags)).toBe(true);
  expect(hiddenServices(flags)).toEqual(expect.arrayContaining(["data", "games", "gift-cards", "topups", "subscriptions", "prepaid", "stars"]));
  expect(controlList().map(x => x.key)).not.toContain("source:foxreload");
  expect(blocked([], "stars")).toBe(true);
  expect(blocked([], "esim", "source:foxreload")).toBe(true);
  expect(blocked(flags, "esim")).toBe(false);
  expect(blocked(["source:bitcall"], "esim")).toBe(true);
});
