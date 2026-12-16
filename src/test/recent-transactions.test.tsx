// @vitest-environment jsdom
import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RecentTransactions } from "@/app/dashboard/wallet/RecentTransactions";

it("filters recent wallet entries without treating unknown types as credits or debits", () => {
  render(<RecentTransactions rows={[
    { direction: "in", content: <p key="credit">Top-up</p> },
    { direction: "unknown", content: <p key="unknown">Unknown</p> },
  ]} />);
  const select = screen.getByRole("combobox", { name: "Recent transactions" });
  fireEvent.change(select, { target: { value: "in" } });
  expect(screen.getByText("Top-up")).toBeTruthy();
  expect(screen.queryByText("Unknown")).toBeNull();
  fireEvent.change(select, { target: { value: "out" } });
  expect(screen.getByRole("status").textContent).toMatch(/No matching entries/);
  fireEvent.change(select, { target: { value: "all" } });
  expect(screen.getByText("Unknown")).toBeTruthy();
});
