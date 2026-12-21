// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SalesPanel } from "@/app/admin/(console)/integrations/SalesPanel";

const controls = [{ key: "stars", label: "Stars", routes: ["source:digital"] }, { key: "source:digital", label: "Digital", routes: [] }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("requires confirmation, posts one revision and shows overlapping pauses", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ paused: ["source:digital"], revision: "second" }));
  vi.stubGlobal("fetch", fetcher);
  render(<SalesPanel controls={controls} initial={{ paused: [], revision: "first" }} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Pause Digital" }));
  fireEvent.click(screen.getByText("Cancel"));
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Pause Digital" }));
  fireEvent.click(screen.getByText("Confirm pause"));
  expect(await screen.findByText("All sources paused")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Resume Digital" })).toBeTruthy();
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ key: "source:digital", pause: true, revision: "first" });
});

it("never offers a write when the state could not be read", () => {
  render(<SalesPanel controls={controls} initial={null} disabled={false} />);
  expect(screen.getAllByRole("button").every(button => button.hasAttribute("disabled"))).toBe(true);
});
