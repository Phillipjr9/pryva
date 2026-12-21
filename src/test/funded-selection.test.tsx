// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { bindCheckoutReturn, prepareSelection, startCheckoutReturn, suggestedFunding, takeSelection } from "@/lib/payments/checkout-return";
import { ProxyShop } from "@/app/dashboard/proxies/ProxyShop";
import { readPendingPaystackTopUps, rememberPaystackTopUp } from "@/lib/payments/paystack-topup-intent";

const ref = "TOP-aaaaaaaaaaaaaaaaaaaaaaaa";
afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); vi.unstubAllGlobals(); });

it("prefills a small shortfall and restores the account choice once for the right buyer", () => {
  const selection = { product: "item-23", quantity: 3, page: 2 };
  startCheckoutReturn("buyer", "/dashboard/accounts", 255, selection);
  window.history.replaceState(null, "", "/dashboard/wallet#fund-order");
  expect(suggestedFunding("buyer")).toBe("255");
  expect(suggestedFunding("other")).toBe("");
  rememberPaystackTopUp(localStorage, "buyer", { reference: ref, amount: 255 });
  expect(readPendingPaystackTopUps(localStorage, "buyer")[0].amount).toBe(255);
  bindCheckoutReturn("buyer", ref);
  prepareSelection("buyer", ref);
  window.history.replaceState(null, "", "/dashboard/accounts");
  expect(takeSelection("other")).toBeNull();
  expect(takeSelection("buyer")).toEqual(selection);
  expect(takeSelection("buyer")).toBeNull();
});

it.each(["current", "removed"])("rechecks a %s proxy selection without purchasing", async product => {
  startCheckoutReturn("buyer", "/dashboard/proxies", 200, { product, country: "US", region: "Random", format: 3 });
  window.history.replaceState(null, "", "/dashboard/wallet#fund-order");
  bindCheckoutReturn("buyer", ref);
  prepareSelection("buyer", ref);
  window.history.replaceState(null, "", "/dashboard/proxies");
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith("plans") ? {
    plans: [{ id: "current", label: "One", quantity: 1, priceNgn: 1500 }], countries: [{ code: "US", name: "USA", states: ["Random"] }], expiryHours: 24,
  } : { slots: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(<ProxyShop wallet={{ userId: "buyer", balance: 2000 }} />);
  expect(await screen.findByRole("button", { name: "Buy proxy" })).toHaveProperty("disabled", product === "removed");
  if (product === "current") expect(screen.getByLabelText(/Connection format/)).toHaveProperty("value", "3");
  expect(fetcher.mock.calls.some(([url]) => url.includes("purchase"))).toBe(false);
});

it("suggests the deposit minimum for a smaller shortfall without invalidating prior payments", () => {
  startCheckoutReturn("buyer", "/dashboard/accounts", 35, {});
  window.history.replaceState(null, "", "/dashboard/wallet#fund-order");
  expect(suggestedFunding("buyer")).toBe("100");
  rememberPaystackTopUp(localStorage, "buyer", { reference: ref, amount: 35 });
  expect(readPendingPaystackTopUps(localStorage, "buyer")[0].amount).toBe(35);
});
