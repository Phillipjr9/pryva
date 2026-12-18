// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ServiceExplorer } from "@/components/dashboard/ServiceExplorer";
import { rankServices } from "@/lib/services/top-services";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("uses order volume, excludes singletons and never suggests unknown categories", () => {
  expect(rankServices([{ category: "esim", requests: 4 }, { category: "unknown", requests: 30 },
    { category: "data", requests: 1 }, { category: "social", requests: 12 }])).toEqual(["social", "esim"]);
});

it("lists the most ordered services before other categories without fetching inventories", async () => {
  const fetcher = vi.fn(async (url: string) => Response.json({ ok: true, country: "ng", live: true, items: [], nextCursor: null, url }));
  vi.stubGlobal("fetch", fetcher);
  render(<ServiceExplorer initialCountry="ng" initialCategory={null} enableDigitalCatalogue topCategories={["social", "esim"]} />);
  expect(screen.queryByRole("combobox")).toBeNull();
  for (const [name, path] of [["Temporary email inbox", "inbox"], ["Residential proxies", "proxies"]]) {
    expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(`/dashboard/${path}`);
  }
  expect(screen.queryByRole("link", { name: /Telegram Stars/ })).toBeNull();
  const first = screen.getByRole("button", { name: "Social media boosts" });
  expect(screen.getByRole("heading", { name: "Featured services" })).toBeTruthy();
  const otp = screen.getByRole("button", { name: "SMS OTP verification" });
  const accounts = screen.getByRole("link", { name: /Social & Digital Accounts/i });
  expect(otp.compareDocumentPosition(accounts) & 4).toBeTruthy();
  expect(accounts.compareDocumentPosition(first) & 4).toBeTruthy();
  expect(first.compareDocumentPosition(screen.getByRole("button", { name: "eSIM data plans" })) & 4).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(first);
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(fetcher.mock.calls[0][0]).toContain("feed=social&offset=0");
});

it("keeps earlier live offers when fetching the next page", async () => {
  const fetcher = vi.fn(async (url: string) => {
    const next = url.includes("offset=24");
    const item = { id: next ? "otp-b" : "otp-a", category: "verification", name: next ? "Second app" : "First app", description: "Live offer", tag: "Messaging",
      artwork: { kind: "service", name: "numbers" }, source: "live", coverage: "catalog-country", stock: 7, myUnits: null, price: null, action: null };
    return Response.json({ ok: true, country: "ng", live: true, items: [item], nextOffset: next ? null : 24 });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<ServiceExplorer initialCountry="ng" initialCategory="verification" topCategories={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Load more: SMS OTP verification" }));
  expect(await screen.findByRole("heading", { name: "Second app" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "First app" })).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
