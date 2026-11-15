// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BoostPurchaseForm } from "@/app/dashboard/services/boost/[id]/BoostPurchaseForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const listing = { id: "live-boost-0123456789abcdef0123", name: "Followers", tag: "Followers", perThousand: 1500, min: 1000, max: 10000 };
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
function submit() {
  fireEvent.change(screen.getByLabelText("Profile or post link"), { target: { value: "https://instagram.com/test" } });
  fireEvent.click(screen.getByRole("button", { name: /Pay .* from wallet/ }));
}
describe("boost browser recovery", () => {
  it("shows the current destination with a safe link for recognised social platforms", () => {
    render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="a" />);
    const input = screen.getByLabelText("Profile or post link");
    fireEvent.change(input, { target: { value: "instagram.com/test" } });
    const open = screen.getByRole("link", { name: "Open profile or post" });
    expect(open.getAttribute("href")).toBe("https://instagram.com/test");
    expect(open.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText(/cannot automatically verify the account/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "https://www.tiktok.com/@person/video/123" } });
    expect(screen.getByRole("link", { name: "Open profile or post" }).getAttribute("href")).toBe("https://www.tiktok.com/@person/video/123");
    for (const unsafe of ["https://instagram.com.evil.test/test", "https://instagram.com@evil.test/test", "http://instagram.com/test", "https://127.0.0.1/test", "javascript:alert(1)"]) {
      fireEvent.change(input, { target: { value: unsafe } });
      expect(screen.queryByRole("link", { name: "Open profile or post" }), unsafe).toBeNull();
    }
  });
  it("offers destination checks beyond the first six platforms without trusting arbitrary subdomains", () => {
    render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="a" />);
    const input = screen.getByLabelText("Profile or post link");
    for (const url of ["https://open.spotify.com/artist/example", "https://discord.gg/example", "https://www.linkedin.com/in/example", "https://reddit.com/r/example", "https://soundcloud.com/example", "https://www.bilibili.com/video/example", "https://music.apple.com/album/example", "https://www.mixcloud.com/example"]) {
      fireEvent.change(input, { target: { value: url } });
      expect(screen.getByRole("link", { name: "Open profile or post" }).getAttribute("href")).toBe(url);
    }
    fireEvent.change(input, { target: { value: "https://unreviewed.example/profile" } });
    expect(screen.queryByRole("link", { name: "Open profile or post" })).toBeNull();
    expect(screen.getByText(/direct check link is not available/)).toBeTruthy();
  });
  it("reuses a saved request after a lost response and reload, scoped to the account", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    const first = render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="a" />);
    submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/check your wallet and orders/i));
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.expectedPriceNgn).toBe(1500);
    const key = sent.requestId;
    first.unmount();
    const second = render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="a" />);
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).requestId).toBe(key);
    second.unmount();
    render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="b" />);
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).requestId).not.toBe(key);
  });
  it("sends the newly displayed total after a price conflict while retaining the recovery ID", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ ok: false, code: "PRICE_CHANGED", error: "Check your orders, then refresh and confirm the current price." }) });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="a" />);
    submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/confirm the current price/i));
    const first = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(first.expectedPriceNgn).toBe(1500);
    view.rerender(<BoostPurchaseForm listing={{ ...listing, perThousand: 1800 }} walletBalance={10000} userId="a" />);
    fireEvent.click(screen.getByRole("button", { name: /Pay .* from wallet/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const next = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(next.expectedPriceNgn).toBe(1800);
    expect(next.requestId).toBe(first.requestId);
  });

  it("shows review instead of claiming a pending boost started", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, pending: true, order: { reference: "PRY-123" }, message: "Needs review" }) }));
    render(<BoostPurchaseForm listing={listing} walletBalance={10000} userId="a" />);
    submit();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Needs review"));
    expect(screen.queryByText("Boost started")).toBeNull();
    expect(screen.queryByRole("button", { name: /Buy another/ })).toBeNull();
  });
});
