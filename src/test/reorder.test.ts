import { expect, it } from "vitest";
import { reorderLink } from "@/lib/services/reorder";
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
