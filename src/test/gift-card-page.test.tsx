import { describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import GiftCardsPage from "@/app/(site)/gift-cards/page";
import { POST } from "@/app/api/gift-cards/purchase/route";
import { buildServiceExplorer } from "@/lib/services/service-explorer";

vi.mock("@/lib/services/storefront", () => ({ storefrontHidden: async () => [] }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

describe("retired wallet gifts", () => {
  it("returns not found for the public product page", () => expect(() => GiftCardsPage()).toThrow("NOT_FOUND"));
  it("removes the page and product from discovery", async () => {
    expect((await sitemap()).some(entry => entry.url.endsWith("/gift-cards"))).toBe(false);
    expect(buildServiceExplorer("ng").some(item => item.id === "pryva-wallet-gifts")).toBe(false);
  });
  it("refuses new issuance", async () => {
    const response = await POST(new Request("https://pryva.test/api/gift-cards/purchase", {method: "POST"}));
    expect(response.status).toBe(410);
  });
});
