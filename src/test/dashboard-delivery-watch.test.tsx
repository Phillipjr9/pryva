// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LiveCodeCard } from "@/components/dashboard/LiveCodeCard";

function start(lifetime = 300_000) {
  vi.useFakeTimers();
  const now = Date.now();
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<LiveCodeCard initialNow={now} codes={[{ id: "order", productName: "Number", planLabel: "Single use", region: "US", amount: 1000, hasCode: false, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + lifetime).toISOString() }]} />);
  return fetcher;
}
async function tick(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("announces arrival once, keeps delivery private until reveal and conceals it again", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const fetcher = start();
  fetcher.mockResolvedValueOnce(Response.json({ state: "ready" })).mockResolvedValueOnce(Response.json({ address: "+15550001111", code: "345612" }));
  await tick(25_000);
  expect(screen.getByText(/code has arrived/)).toBeTruthy();
  expect(fetcher.mock.calls[0][0]).toBe("/api/orders/order/sync?view=dashboard");
  await tick(30_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).not.toContain("345612");
  await act(async () => { fireEvent.click(screen.getByText("Reveal details")); });
  expect(document.body.textContent).toContain("345612");
  await tick(30_000);
  expect(document.body.textContent).not.toContain("345612");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("pauses in background, backs off on throttling and stops on expiry", async () => {
  const fetcher = start(130_000);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await tick(30_000);
  expect(fetcher).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  fetcher.mockResolvedValueOnce(new Response(null, { status: 429 })).mockResolvedValueOnce(Response.json({ state: "waiting" }));
  await tick(70_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await tick(60_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Reveal details")).toBeNull();
});
