// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CheckoutReview } from "@/components/purchase/CheckoutReview";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("shows the total and wallet impact, then disables the expired quote", () => {
  vi.useFakeTimers();
  const pay = vi.fn();
  render(<CheckoutReview summary="Travel data" amount={3255} balance={5000} expiresAt={new Date(Date.now() + 1000).toISOString()} busy={false} onConfirm={pay}>One profile</CheckoutReview>);
  for (const value of ["₦3,255", "₦5,000", "₦1,745"]) expect(screen.getByText(value)).toBeTruthy();
  const button = screen.getByRole("button");
  expect(button).toHaveProperty("disabled", false);
  act(() => vi.advanceTimersByTime(1001));
  expect(button).toHaveProperty("disabled", true);
  fireEvent.click(button);
  expect(pay).not.toHaveBeenCalled();
});

it("blocks quotes with malformed expiry", () => {
  render(<CheckoutReview summary="Stars" amount={500} expiresAt="invalid" busy={false} onConfirm={vi.fn()}>Recipient</CheckoutReview>);
  expect(screen.getByRole("button")).toHaveProperty("disabled", true);
});
