// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ServiceExplorer } from "@/components/dashboard/ServiceExplorer";
import { EXPLORER_CATEGORIES, explorerCategory, mergeExplorerSources, type ExplorerItem } from "@/lib/services/service-explorer";
import { SERVICE_IDS } from "@/lib/services/registry";

const offer = (id: string, name: string): ExplorerItem => ({
  id, name, category: "esim", description: "Travel data", tag: "eSIM", artwork: { kind: "service", name: "esim" },
  source: "catalog", coverage: "unconfirmed", stock: null, myUnits: null, price: null,
  action: { label: "Check offer", href: `/dashboard/digital-esims?product=${id}` },
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });
it("places every category in an accessible, grouped dropdown", () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, country: "ng", live: true, items: [] }) })));
  render(<ServiceExplorer initialCountry="ng" initialCategory={null} />);
  const picker = screen.getByRole("combobox", { name: "Service category" }) as HTMLSelectElement;
  expect(picker.value).toBe("all");
  expect(within(picker).getAllByRole("option")).toHaveLength(EXPLORER_CATEGORIES.length + 1);
  for (const entry of EXPLORER_CATEGORIES) {
    expect(within(picker).getByRole("option", { name: entry.label }).getAttribute("value")).toBe(entry.id);
  }
  for (const group of ["Phone & connectivity", "Digital products & accounts", "Growth & everyday tools"]) {
    expect(within(picker).getByRole("group", { name: group })).toBeTruthy();
  }
  expect(picker.className).toContain("min-h-11");
});

it("recognizes every service family and keeps offers from different sources on the same shelf", () => {
  expect(EXPLORER_CATEGORIES.map((item) => item.id)).toEqual([...SERVICE_IDS]);
  for (const id of SERVICE_IDS) expect(explorerCategory(id)).toBe(id);
  expect(mergeExplorerSources([[offer("one", "Plan")], [offer("two", "Plan")]]).map((item) => item.id)).toEqual(["one", "two"]);
});
it("renders live, reviewed and digital catalogue eSIMs together, with their own checkout links", async () => {
  const digitalId = `digital-${"a".repeat(24)}`;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => url.startsWith("/api/services/digital-catalog?") ? {
    ok: true, items: [{ id: digitalId, name: "Catalogue travel plan", stock: "reported", checkout: "esims" }], nextCursor: null,
  } : { ok: true, country: "ng", live: true, items: [{ ...offer("live", "Live travel plan"), source: "live", price: 1200, action: { label: "Buy eSIM", href: "/dashboard/esim/live" } }] } })));
  render(<ServiceExplorer initialCountry="ng" initialCategory="esim" enableDigitalCatalogue reviewedItems={[offer("reviewed", "Reviewed travel plan")]} />);
  const liveCard = (await screen.findByRole("heading", { name: "Live travel plan" })).closest("article")!;
  expect(within(liveCard).getByRole("link").getAttribute("href")).toBe("/dashboard/esim/live");
  for (const name of ["Reviewed travel plan", "Catalogue travel plan"]) {
    const card = (await screen.findByRole("heading", { name })).closest("article")!;
    expect(within(card).getByRole("link").getAttribute("href")).toContain("/dashboard/digital-esims?product=");
  }
});
it("finds a game's top-up even when it is filed under the supplier's general top-up shelf", async () => {
  const id = `digital-${"b".repeat(24)}`;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => {
    if (url.startsWith("/api/services/digital-catalog?")) {
      const params = new URL(url, "https://example.test").searchParams;
      return { ok: true, items: !params.has("category") ? [{ id, name: "Mobile Legends diamonds", stock: "reported", checkout: "topups" }] : [], nextCursor: null };
    }
    return { ok: true, categories: [], country: "ng", live: true, items: [] };
  } })));
  render(<ServiceExplorer initialCountry="ng" initialCategory="games" enableDigitalCatalogue />);
  const card = (await screen.findByRole("heading", { name: "Mobile Legends diamonds" })).closest("article")!;
  expect(within(card).getByRole("link").getAttribute("href")).toBe(`/dashboard/digital-topups?product=${id}`);
});
it("keeps all gift-card offers visible rather than hiding a more expensive supplier", () => {
  const gift = (id: string, price: number): ExplorerItem => ({ ...offer(id, "Same gift card"), category: "gift-cards", price,
    giftCardEquivalenceKey: "same-reviewed-terms" });
  render(<ServiceExplorer initialCountry="ng" initialCategory="gift-cards" reviewedItems={[gift("cheap", 1000), gift("other", 1200)]} />);
  expect(screen.getAllByRole("heading", { name: "Same gift card" })).toHaveLength(2);
});

it("keeps the same live app offer available in Virtual numbers & rentals and SMS OTP verification without changing country", async () => {
  const otp: ExplorerItem = {
    id: `otp-${"a".repeat(24)}`, category: "verification", name: "WhatsApp", description: "Live offer",
    tag: "Messaging", artwork: { kind: "brand", name: "whatsapp" }, source: "live", coverage: "catalog-country",
    stock: 5, myUnits: null, price: 1058, action: { label: "Choose service", href: `/dashboard/services/otp/otp-${"a".repeat(24)}?country=ng` },
  };
  const fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => ({
    ok: true, country: "ng", live: true, items: new URL(url, "https://example.test").searchParams.get("feed") === "verification" ? [otp] : [],
  }) }));
  vi.stubGlobal("fetch", fetchMock);
  render(<ServiceExplorer initialCountry="ng" initialCategory="numbers" topCategories={[]} />);
  expect(await screen.findByRole("button", { name: /WhatsApp.*1 option/ })).toBeTruthy();
  const numberSection = screen.getByRole("region", { name: "Apps for single-use numbers" });
  expect(within(numberSection).getByRole("link", { name: "Choose service" }).getAttribute("href")).toBe(`${otp.action?.href}&from=numbers`);
  fireEvent.click(screen.getByRole("button", { name: /All services/ }));
  fireEvent.click(screen.getByRole("button", { name: "SMS OTP verification" }));
  expect(screen.getByRole("heading", { level: 1, name: "SMS OTP verification" })).toBeTruthy();
  const card = (await screen.findByRole("heading", { name: "WhatsApp" })).closest("article")!;
  expect(within(card).getByRole("link", { name: "Choose service" }).getAttribute("href")).toBe(otp.action?.href);
  expect(new URLSearchParams(window.location.search).get("country")).toBe("ng");
  expect(fetchMock.mock.calls.map(([url]) => new URL(url, "https://example.test").searchParams.get("feed")).sort()).toEqual(["numbers", "verification", "verification"]);
});

it("loads the live data catalogue inside the data category without unrelated feeds", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const fetchMock = vi.fn(async (url: string) => { void url; return ({ ok: true, json: async () => ({
    plans: [{ id: "bundle-1", networkCode: "01", network: "MTN", name: "Live 1GB bundle", publishedAmountKobo: 50000 }],
    checkedAt: "2026-11-11T20:00:00Z", stale: false, checkoutReason: "Checkout is being connected.",
  }) }); });
  vi.stubGlobal("fetch", fetchMock);
  render(<ServiceExplorer initialCountry="us" initialCategory="data" enableDigitalCatalogue />);
  expect(await screen.findByRole("heading", { name: "Live 1GB bundle" })).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe("/api/airtime/plans");
  expect(timeout).toHaveBeenCalledWith(65_000);
  expect(screen.queryByText(/Some live listings could not be loaded/)).toBeNull();
  expect(screen.getByText(/Purchases are not available from this catalogue yet/)).toBeTruthy();
  timeout.mockRestore();
});
