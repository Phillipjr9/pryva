// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProxyShop } from "@/app/dashboard/proxies/ProxyShop";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("proxy plans that fail to load", () => {
  it("replaces the loading message with the error and recovers on retry", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/proxies/orders")) return Response.json({ slots: [], available: 0, active: 0, next: null });
      return fail
        ? Response.json({ error: "Proxy plans are not available right now." }, { status: 503 })
        : Response.json({ plans: [{ id: "p1", label: "Starter", quantity: 1, priceNgn: 1500 }], countries: [{ code: "NG", name: "Nigeria", states: ["Random"] }], expiryHours: 6 });
    }));
    render(<ProxyShop />);

    expect((await screen.findByRole("alert")).textContent).toContain("Proxy plans are not available right now.");
    expect(screen.queryByText(/Loading current plans/)).toBeNull();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Starter/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
