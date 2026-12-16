// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MobileCheckout } from "@/app/dashboard/data/MobileCheckout";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it.each([true, false])("requires recipient confirmation and locks a submitted offer (expired=%s)", async expired => {
  const send = vi.fn().mockRejectedValue(new Error("timeout"));
  vi.stubGlobal("fetch", send);
  render(<MobileCheckout available={900} offer={{ id: "offer", requestId: "attempt", network: "MTN", label: "1 GB", totalNgn: 600, expiresAt: Date.now() + (expired ? -1 : 60000) }} />);
  const review = screen.getByText("Review purchase");
  expect(review.hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "08012345678" } });
  fireEvent.click(review);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Pay ₦600"));
  expect((await screen.findByRole("status")).textContent).toContain(expired ? "Offer expired" : "Delivery not confirmed");
  expect(send).toHaveBeenCalledTimes(expired ? 0 : 1);
  expect(screen.queryByText("Pay ₦600")).toBeNull();
});

it("clears confirmation on repricing and rechecks spendable balance", () => {
  const offer = { id: "bundle", requestId: "attempt", network: "MTN", label: "1 GB", totalNgn: 600, expiresAt: Date.now() + 60000 };
  const { rerender } = render(<MobileCheckout available={900} offer={offer} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "08012345678" } });
  fireEvent.click(screen.getByText("Review purchase"));
  rerender(<MobileCheckout available={500} offer={offer} />);
  expect(screen.queryByText("Pay ₦600")).toBeNull();
  rerender(<MobileCheckout available={900} offer={{ ...offer, totalNgn: 700 }} />);
  expect(screen.queryByText("Pay ₦700")).toBeNull();
  expect(screen.getByText("Review purchase").hasAttribute("disabled")).toBe(true);
});
