// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DataPlansForm } from "@/app/dashboard/data/DataPlansForm";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("offers only reported networks and keeps the network selector and bundle search in sync", async () => {
  const fetchMock = vi.fn(async () => Response.json({
    plans: [
      { id: "mtn", networkCode: "01", network: "MTN", name: "MTN 1GB", dataType: "Daily", publishedAmountKobo: 50000 },
      { id: "glo", networkCode: "02", network: "Glo", name: "Glo 2GB", dataType: "Weekly", publishedAmountKobo: 60000 },
    ], checkedAt: "2026-11-12T12:00:00Z", stale: false, checkoutReason: "Checkout is not connected.",
  }));
  vi.stubGlobal("fetch", fetchMock);
  render(<DataPlansForm />);
  const group = await screen.findByRole("group", { name: "Quick network shortcuts" });
  expect(within(group).queryByRole("button", { name: "Airtel" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Search bundles"), { target: { value: "2GB" } });
  fireEvent.click(within(group).getByRole("button", { name: "MTN" }));
  expect(screen.getByRole("combobox", { name: "Network" })).toHaveProperty("value", "01");
  expect(screen.getByLabelText("Search bundles")).toHaveProperty("value", "");
  expect(within(group).getByRole("button", { name: "MTN" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("heading", { name: "MTN 1GB" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Glo 2GB" })).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Checkout is not connected/)).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Network" }), { target: { value: "02" } });
  expect(within(group).getByRole("button", { name: "Glo" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(within(group).getByRole("button", { name: "All networks" }));
  expect(screen.getByRole("heading", { name: "MTN 1GB" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Glo 2GB" })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Sort by" }), { target: { value: "high" } });
  expect(screen.getAllByRole("article")[0].textContent).toContain("Glo 2GB");
  fireEvent.change(screen.getByRole("combobox", { name: "Bundle type" }), { target: { value: "Daily" } });
  expect(screen.queryByRole("heading", { name: "Glo 2GB" })).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("loads the next bundle page and resets pagination on search", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    const params = new URL(url, "https://example.org").searchParams;
    const offset = Number(params.get("offset"));
    const name = params.has("q") ? "Monthly" : `Bundle ${offset}`;
    return Response.json({
      plans: [{ id: name, name, network: "MTN", networkCode: "01", publishedAmountKobo: 50000 }],
      page: { offset, total: 21, networks: [["01", "MTN"]], types: [] },
      checkedAt: "2026-11-12T12:00:00Z", stale: false, checkoutReason: "Checkout is not connected.",
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<DataPlansForm />);
  fireEvent.click(await screen.findByRole("button", { name: "Next bundles" }));
  expect(await screen.findByRole("heading", { name: "Bundle 20" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search bundles"), { target: { value: "monthly" } });
  expect(await screen.findByRole("heading", { name: "Monthly" })).toBeTruthy();
  expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/airtime/plans?q=monthly");
});
