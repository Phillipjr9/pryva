// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SavedServices } from "@/components/dashboard/SavedServices";

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });
it("keeps favourites account-specific and opens a category without making a purchase", async () => {
  const choose = vi.fn();
  const view = render(<SavedServices userId="one" current="esim" />);
  fireEvent.click(screen.getByText(/Add to favourites/));
  view.unmount();
  const other = render(<SavedServices userId="two" />);
  expect(screen.queryByText("eSIM data plans")).toBeNull();
  other.unmount();
  render(<SavedServices userId="one" onChoose={choose} />);
  fireEvent.click(await screen.findByRole("button", { name: "eSIM data plans" }));
  expect(choose).toHaveBeenCalledWith("esim");
});
it("ignores unrecognized stored values and clears recent visits", async () => {
  sessionStorage.setItem("pryva:recent:v1:one", JSON.stringify(["https://invalid.example", "esim", "esim"]));
  render(<SavedServices userId="one" />);
  expect((await screen.findByRole("link")).getAttribute("href")).toBe("/dashboard/services?category=esim");
  fireEvent.click(screen.getByText("Clear recent"));
  expect(screen.queryByRole("link")).toBeNull();
  expect(sessionStorage.length).toBe(0);
});
