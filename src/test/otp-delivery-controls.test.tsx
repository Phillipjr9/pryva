// @vitest-environment jsdom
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
