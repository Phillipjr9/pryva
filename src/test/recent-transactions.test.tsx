// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RecentTransactions } from "@/app/dashboard/wallet/RecentTransactions";

afterEach(cleanup);

it("filters recent wallet entries without treating unknown types as credits or debits", () => {
  render(<RecentTransactions rows={[
    { direction: "in", searchText: "Top-up REF-123", content: <p key="credit">Top-up</p> },
    { direction: "unknown", searchText: "Unknown ABC-456", content: <p key="unknown">Unknown</p> },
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

it("searches only the loaded entries and combines search with the direction filter", () => {
  render(<RecentTransactions rows={[
    { direction: "in", searchText: "Top-up RFD-123", content: <p key="in">Top-up</p> },
    { direction: "out", searchText: "Order PRY-456", content: <p key="out">Order</p> },
  ]} />);
  fireEvent.change(screen.getByRole("searchbox", { name: "Search recent activity" }), { target: { value: "rfd-123" } });
  expect(screen.getByText("Top-up")).toBeTruthy();
  expect(screen.queryByText("Order")).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Recent transactions" }), { target: { value: "out" } });
  expect(screen.getByRole("status").textContent).toMatch(/No matching entries/);
});
