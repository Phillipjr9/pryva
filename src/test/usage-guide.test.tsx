import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { orderGuide, UsageGuide } from "@/components/purchase/UsageGuide";
import { ORDER_SERVICE_TAGS } from "@/lib/services/registry";

const order = { service: "subscriptions" as const, productSlug: "telegram-stars", status: "delivered", refundedAt: null };

it.each(ORDER_SERVICE_TAGS)("provides numbered instructions and private support for %s", service => {
  const kind = orderGuide({ ...order, service, productSlug: "standard" });
  expect(kind).toBe(service);
  const html = renderToStaticMarkup(<UsageGuide kind={kind!} reference="REF-1" />);
  expect(html.match(/<li>/g)?.length).toBeGreaterThanOrEqual(3);
  expect(html).toContain("/dashboard/support#ask=");
  expect(html).toContain("REF-1");
});

it("distinguishes direct delivery, rentals and codes", () => {
  expect(orderGuide(order)).toBe("stars");
  for (const productSlug of ["direct-topup", "login-topup"]) expect(orderGuide({ ...order, productSlug })).toBe("topup");
  expect(orderGuide({ ...order, service: "numbers", productSlug: "rent-ng-7", status: "active" })).toBe("rental");
  expect(orderGuide({ ...order, service: "gift-cards", productSlug: "digital-code" })).toBe("gift-cards");
});

it("does not give success instructions on unsettled or refunded orders", () => {
  for (const status of ["processing", "review", "failed", "expired", "refunded"]) expect(orderGuide({ ...order, status })).toBeNull();
  expect(orderGuide({ ...order, refundedAt: new Date() })).toBeNull();
});

it("uses a single recognized platform and never echoes arbitrary listing text", () => {
  const render = (accountTitle: string) => renderToStaticMarkup(<UsageGuide kind="accounts" accountTitle={accountTitle} />);
  expect(render("Gmail mailbox")).toContain("Add another account");
  expect(render("Instagram with Gmail")).not.toContain("Add another account");
  expect(render("custom-untrusted-text")).not.toContain("custom-untrusted-text");
});
