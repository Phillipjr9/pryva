import { expect, it } from "vitest";
import { otpCostChanges } from "@/lib/admin/otp-cost-changes";
const row = { sms6:true, intent:"ng:offer", name:"Mail", region:"NG", amount:1000, cost:900, status:"active", refunded:null };
it("only compares the two latest usable costs for the same selection", () => {
  expect(otpCostChanges([row, {...row, intent:"us:offer"}, {...row, cost:null}, {...row, cost:500, refunded:new Date()}, {...row, cost:700}, {...row, cost:100}])).toMatchObject([{increase:200, previous:700}]);
});
it("flags losses even without an increase and excludes other engines", () => {
  expect(otpCostChanges([{...row,cost:1100}, {...row,cost:1200}])).toMatchObject([{belowFloor:true}]);
  expect(otpCostChanges([row, {...row,sms6:false,cost:100}])).toEqual([]);
});
