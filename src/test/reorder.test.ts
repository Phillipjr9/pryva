import { expect, it } from "vitest";
import { newRentalLink, reorderLink } from "@/lib/services/reorder";
import { FOXRELOAD_PROVIDER } from "@/lib/services/order-providers";
const order = { provider: FOXRELOAD_PROVIDER, productSlug: "digital-code", service: "gift-cards", status: "delivered", refundedAt: null };
it("uses only public product IDs and never replays an original purchase", () => {
  expect(reorderLink(order, "private-product")).toMatch(/^\/dashboard\/digital-codes\?product=digital-[a-f0-9]{24}$/);
  expect(reorderLink(order)).toBeNull();
  expect(reorderLink({ ...order, refundedAt: new Date() }, "private-product")).toBeNull();
  expect(reorderLink({ ...order, provider: null }, "private-product")).toBeNull();
});
it.each(["processing", "active", "review", "refunded", "cancelled"])("does not offer a repeat purchase for %s", status => {
  expect(reorderLink({ ...order, status }, "private-product")).toBeNull();
});
it.each([["rent-uk-30", "gb"], ["rent-ng-90", "ng"], ["rent-us-30", "us"]])("opens only rental listings for %s", (slug, country) => {
  expect(newRentalLink(slug)).toBe(`/dashboard/services?category=numbers&rentals=1&country=${country}`);
});
it("does not pass unknown identifiers to the marketplace", () => {
  expect(newRentalLink("private-id")).toBe("/dashboard/services?category=numbers&rentals=1");
});
