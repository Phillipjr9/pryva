// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProxyShop } from "@/app/dashboard/proxies/ProxyShop";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const plan = { plans: [{ id: "one", label: "One", quantity: 1, priceNgn: 1150 }], countries: [{ code: "US", name: "United States", states: ["Random"] }], expiryHours: 6 };

describe("proxy listing recovery", () => {
  it("shows failure instead of endless loading and allows a fresh retry", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/proxies/orders") return Response.json({ slots: [] });
      reads++;
      return reads === 1
        ? Response.json({ error: "Plans unavailable." }, { status: 500 })
        : Response.json({ ...plan, stale: false });
    }));
    render(<ProxyShop />);
    expect(await screen.findByText("Plans unavailable.")).toBeTruthy();
    expect(screen.queryByText("Loading current plans…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry plans" }));
    expect(await screen.findByLabelText("Plan")).toBeTruthy();
    expect(reads).toBe(2);
  });
  it("does not retry before a supplier cooldown or retry a sign-in failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/proxies/orders"
      ? Response.json({ slots: [] }) : Response.json({ error: "Please wait." }, { status: 503, headers: { "Retry-After": "30" } })));
    const view = render(<ProxyShop />);
    const button = await screen.findByRole("button", { name: "Please wait before retrying" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/proxies/orders"
      ? Response.json({ slots: [] }) : Response.json({ error: "Please sign in." }, { status: 401 })));
    render(<ProxyShop />);
    expect(await screen.findByText("Please sign in.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry plans" })).toBeNull();
  });
  it("warns when showing a last-good catalogue", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/proxies/orders"
      ? Response.json({ slots: [] }) : Response.json({ ...plan, stale: true })));
    render(<ProxyShop />);
    expect(await screen.findByText(/These plans may be out of date/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Buy proxy" })).toBeTruthy();
  });
});
