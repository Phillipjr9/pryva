import { expect, it, vi } from "vitest";
import { mobileParameters, reconcileMobile, startMobile, verifyMobileQuote } from "@/lib/services/data/mobile-orders";

const intent = { kind: "data" as const, phone: "08012345678", network: "01", product: "004", totalNgn: 600 };
const claim = { intent, requestId: "mobile-1" };
const quote = { intent, costKobo: 50000, expiresAt: Date.now() + 60000 };
const completed = { statuscode: "200", orderstatus: "ORDER_COMPLETED" };
function fixture(payload = completed) {
  return {
    reserveOnce: vi.fn().mockResolvedValueOnce(claim).mockResolvedValue(null),
    submit: vi.fn().mockRejectedValue(new Error("timeout")),
    lookup: vi.fn().mockResolvedValue({ ...claim, payload }),
    settleOnce: vi.fn().mockResolvedValue(true),
  };
}
it("reconciles a lost response without repeating the purchase", async () => {
  const ports = fixture();
  expect(await startMobile(intent, quote, ports)).toBe("delivered");
  expect(await startMobile(intent, quote, ports)).toBe("not_claimed");
  expect(ports.submit).toHaveBeenCalledExactlyOnceWith({ RequestID: claim.requestId, MobileNetwork: "01", MobileNumber: intent.phone, DataPlan: "004" });
  expect(ports.settleOnce).toHaveBeenCalledWith(claim, "capture");
});
it.each(["201", "299", "412", "521"])("holds ambiguous %s for review", async statuscode => {
  const ports = fixture({ ...completed, statuscode });
  expect(await reconcileMobile(claim, ports)).toBe("review");
  expect(ports.settleOnce).not.toHaveBeenCalled();
});
it("requires matching identity before releasing funds", async () => {
  const ports = fixture({ statuscode: "500", orderstatus: "ORDER_CANCELLED" });
  ports.lookup.mockResolvedValueOnce({ ...claim, intent: { ...intent, network: "02" }, payload: completed });
  expect(await reconcileMobile(claim, ports)).toBe("review");
  expect(ports.settleOnce).not.toHaveBeenCalled();
  expect(await reconcileMobile(claim, ports)).toBe("review");
  expect(ports.settleOnce).not.toHaveBeenCalled();
  ports.lookup.mockResolvedValueOnce({ ...claim, reversalVerified: true, payload: { statuscode: "500", orderstatus: "ORDER_CANCELLED" } });
  expect(await reconcileMobile(claim, ports)).toBe("cancelled");
  expect(ports.settleOnce).toHaveBeenCalledWith(claim, "release");
});
it("rejects changed, expired or unprofitable quotes before reservation", async () => {
  const ports = fixture();
  for (const patch of [{ costKobo: 60001 }, { expiresAt: 1 }, { intent: { ...intent, product: "4" } }]) {
    expect(await startMobile(intent, { ...quote, ...patch }, ports)).toBe("unavailable");
  }
  expect(ports.reserveOnce).not.toHaveBeenCalled();
});
it("requires current airtime limits, distinct face value and explicit network", () => {
  const airtime = { kind: "airtime" as const, network: "02", phone: intent.phone, amount: 500, totalNgn: 600 };
  const funding = { ...quote, intent: airtime };
  expect(verifyMobileQuote(airtime, funding, Date.now())).toBe(false);
  expect(verifyMobileQuote(airtime, { ...funding, limits: { min: 100, max: 500 } }, Date.now())).toBe(true);
  expect(mobileParameters(airtime, "id")).toMatchObject({ Amount: "500", MobileNetwork: "02" });
});
