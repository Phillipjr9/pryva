// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { InstructionEditor } from "@/app/admin/(console)/instructions/InstructionEditor";
import { ConfirmationGuide } from "@/components/purchase/ConfirmationGuide";
import { AccountFields } from "@/components/purchase/AccountFields";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("previews edits, publishes only the selected product, then removes the override", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ message: "Saved", revision: "first" }))
    .mockResolvedValueOnce(Response.json({ message: "Removed" }));
  vi.stubGlobal("fetch", fetcher);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<InstructionEditor initial={[]} channels={["p1"]} disabled={false} products={[{ kind: "accounts", channel: "", product: "p1:a" }]} />);
  fireEvent.change(screen.getByLabelText(/Recent purchases/), { target: { value: "0" } });
  fireEvent.change(screen.getByLabelText("Heading"), { target: { value: "Your login guide" } });
  fireEvent.change(screen.getByLabelText(/one step per line/), { target: { value: "First step\nSecond step" } });
  expect(screen.getByText(/How to use your purchase · Your login guide/)).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Publish instructions"));
  expect(await screen.findByText("Saved")).toBeTruthy();
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ action: "publish", product: "p1:a", revision: null });
  fireEvent.click(screen.getByText("Remove override"));
  expect(await screen.findByText("Removed")).toBeTruthy();
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ action: "remove", revision: "first" });
});

it("shows the built-in guide until the confirmation receives its own override", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ content: { title: "Custom", steps: ["Check order details."] } }))
    .mockResolvedValueOnce(Response.json({})));
  const view = render(<ConfirmationGuide kind="accounts" reference="ORDER1" />);
  expect(await screen.findByText("Check order details.")).toBeTruthy();
  view.rerender(<ConfirmationGuide kind="accounts" reference="ORDER2" />);
  expect(screen.queryByText("Check order details.")).toBeNull();
  expect(screen.getByText(/Sign in to your account/)).toBeTruthy();
});

it("preserves the entire line on format mismatch", () => {
  const format = { layout: "username", separator: ":" } as const;
  const view = render(<AccountFields line="sample:example" format={format} />);
  expect(screen.getByText("Username")).toBeTruthy();
  view.rerender(<AccountFields line="sample:example:extra" format={format} />);
  expect(view.container.textContent).toBe("sample:example:extra");
});
