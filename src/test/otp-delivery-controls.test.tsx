// @vitest-environment jsdom
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { afterEach, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrderActions } from "@/components/dashboard/OrderActions";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const props = { orderId: "sample", status: "active", expiresAt: null, amount: 500, referenceCode: "+234123456789", service: "numbers", initialNow: Date.now() };
it("copies the full number and the original code including leading zeroes when hidden", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<OrderActions {...props} otpCode="001234" />);
  fireEvent.click(screen.getByText("Hide code"));
  for (const label of ["Copy number", "Copy code"]) {
    await act(async () => { fireEvent.click(screen.getByText(label)); });
  }
  expect(writeText.mock.calls).toEqual([[props.referenceCode], ["001234"]]);
  expect(screen.getAllByText("Copied")).toHaveLength(2);
});
it("limits manual checks and displays a newly received code without a reload", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ok:true,synced:true})).mockResolvedValueOnce(Response.json({ok:true,otpCode:"001234"}));
  vi.stubGlobal("fetch",fetcher);
  await act(async () => { render(<OrderActions {...props} otpCode={null} refreshableCode />); });
  fireEvent.click(screen.getByText(/Check again in/));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(21000); });
  await act(async () => { fireEvent.click(screen.getByText("Check now")); });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Copy code")).toBeTruthy();
});

it("checks automatically at zero and retries a pending refund without a click", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const send = vi.fn().mockResolvedValueOnce(Response.json({pending:true},{status:409})).mockResolvedValueOnce(Response.json({ok:true}));
  vi.stubGlobal("fetch",send);
  const now = Date.now();
  render(<OrderActions {...props} otpCode={null} singleNumberRefundCandidate initialNow={now} expiresAt={new Date(now+2000).toISOString()} />);
  expect(send).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5); });
  expect(send).toHaveBeenCalledWith("/api/orders/sample/refund",expect.objectContaining({method:"POST"}));
  await act(async () => { await vi.advanceTimersByTimeAsync(45000); });
  expect(screen.getByText(/Refunded · Check/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(2);
});

it("continues to recheck pending refunds without requiring a click, at a bounded rate", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const send = vi.fn()
    .mockResolvedValueOnce(Response.json({ pending: true }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ pending: true }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ pending: true }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal("fetch", send);
  const now = Date.now();
  render(<OrderActions {...props} otpCode={null} singleNumberRefundCandidate initialNow={now} expiresAt={new Date(now - 1000).toISOString()} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  await act(async () => { await vi.advanceTimersByTimeAsync(45_000 + 90_000); });
  expect(send).toHaveBeenCalledTimes(3);
  expect(screen.getByText(/automatic checks will continue while this page is open/i)).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(299_998); });
  expect(send).toHaveBeenCalledTimes(3);
  await act(async () => { await vi.advanceTimersByTimeAsync(2); });
  expect(send).toHaveBeenCalledTimes(4);
  expect(screen.getByText(/Refunded · Check/)).toBeTruthy();
});

it("waits while the refund page is hidden instead of polling the supplier", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const send = vi.fn().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal("fetch", send);
  const now = Date.now();
  render(<OrderActions {...props} otpCode={null} singleNumberRefundCandidate initialNow={now} expiresAt={new Date(now - 1000).toISOString()} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(120_001); });
  expect(send).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(send).toHaveBeenCalledTimes(1);
});

it("backs off and retries automatically after the refund rate limit", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const send = vi.fn().mockResolvedValueOnce(Response.json({ error: "Too many attempts" }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal("fetch", send);
  const now = Date.now();
  render(<OrderActions {...props} otpCode={null} singleNumberRefundCandidate initialNow={now} expiresAt={new Date(now - 1000).toISOString()} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
  expect(send).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/Refunded · Check/)).toBeTruthy();
});
