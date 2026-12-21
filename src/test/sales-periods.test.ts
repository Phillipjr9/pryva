import { expect, it } from "vitest";
import { dailySales, salesCsv, salesPeriods, servicePerformance } from "@/lib/admin/sales-periods";
const now = new Date("2026-12-06T23:10Z"); // Monday in Lagos
const sale = { createdAt: new Date("2026-12-06T23:00Z"), status:"active", refunded:null, amount:1000, cost:600, reward:50, service:"numbers" };
it("uses Lagos midnight and Monday, retains refunded costs and ignores reviews", () => {
  const periods = salesPeriods([sale, {...sale,status:"review"}, {...sale,status:"refunded",createdAt:new Date("2026-12-06T22:59Z")}], now, 20);
  expect(periods.map(p => p.contribution)).toEqual([350,350,-300]);
  expect(periods[2].refunds).toBe(1000);
});
it("withholds incomplete estimates", () => {
  expect(salesPeriods([sale], now, 1)[0]).toMatchObject({partial:true, contribution:null});
  expect(salesPeriods([{...sale, service:"esim"}], now, 10)[0]).toMatchObject({missing:1, costs:0, contribution:null});
});
it("ranks complete services, retaining refund losses and unknown-cost refund counts", () => {
  const result = servicePerformance([sale, {...sale,status:"review"}, {...sale,service:"accounts",status:"refunded"},
    {...sale,service:"boosts"}, {...sale,service:"boosts",cost:null,status:"refunded"}]);
  expect(result).toMatchObject([
    {service:"numbers", orders:1, contribution:350, refundRate:0},
    {service:"accounts", contribution:-650, refundRate:1},
    {service:"boosts", contribution:null, missing:1, refundRate:0.5},
  ]);
});
it("exports 30 Lagos days without counting midnight twice or claiming incomplete earnings", () => {
  const days = dailySales([sale, {...sale,status:"refunded",createdAt:new Date("2026-12-06T22:59:59.999Z")}],now,2);
  expect(days[29]).toMatchObject({label:"2026-12-07",count:1,refunds:0,contribution:350});
  expect(days[28]).toMatchObject({label:"2026-12-06",count:1,refunds:1000,partial:true,contribution:null});
  const lines = salesCsv(days).split("\r\n");
  expect(lines).toHaveLength(31);
  expect(lines[29]).toBe("2026-12-06,Partial,1,1000,1000,600,50,0,");
});
