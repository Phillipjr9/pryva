// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const auth = vi.hoisted(() => vi.fn(async () => ({ id: "buyer", walletBalance: 2000 })));
const visibility = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []));
vi.mock("@/lib/services/storefront", () => ({ storefrontHidden: visibility }));
vi.mock("@/lib/identity/auth", () => ({ requireUser: auth }));
vi.mock("@/lib/services/gift-cards/brand-readiness", () => ({ legacyBrandGiftCardSalesEnabled: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import GiftCardsPage from "@/app/dashboard/gift-cards/page";

describe("separate Pryva credit and brand checkout", () => {
  it("allows only legacy redemption and history", async () => {
    const html = renderToStaticMarkup(await GiftCardsPage());
    expect(auth).toHaveBeenCalledWith("/dashboard/gift-cards");
    expect(html).toContain("Previously issued wallet credit");
    expect(html).not.toContain("Send Wallet Credit");
    expect(html).not.toContain("Brand Gift Cards");
    expect(html).not.toContain("/dashboard/services?category=gift-cards");
    // DashboardShell supplies the page's single main landmark.
    expect(html).not.toContain("<main");
  });
});
it("preserves redemption and history without advertising new cards when hidden", async () => {
  visibility.mockResolvedValueOnce(["gift-cards"]);
  const html = renderToStaticMarkup(await GiftCardsPage());
  expect(html).not.toContain("Send Wallet Credit");
  expect(html).toContain("Redeem");
  expect(html).toContain("History");
});
