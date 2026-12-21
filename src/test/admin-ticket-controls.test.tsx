// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminTicketControls } from "@/app/admin/(console)/support/[id]/AdminTicketControls";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); refresh.mockClear(); });

it("closes a conversation with a final reply and can reopen it", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, status: "closed" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, status: "open" }) });
  vi.stubGlobal("fetch", fetcher);
  render(<AdminTicketControls ticketId="ticket-id" status="open" priority="normal" />);
  fireEvent.change(screen.getByLabelText("Reply on this ticket"), { target: { value: "Your issue is fixed." } });
  fireEvent.click(screen.getByRole("button", { name: "Send reply & close" }));
  await screen.findByText("Conversation closed.");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ status: "closed", reply: "Your issue is fixed." });
  fireEvent.click(screen.getByRole("button", { name: "Reopen conversation" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Close conversation" })).toBeTruthy());
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ status: "open" });
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("does not claim closure if the request fails", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Please try again" }) }));
  render(<AdminTicketControls ticketId="ticket-id" status="open" priority="normal" />);
  fireEvent.click(screen.getByRole("button", { name: "Close conversation" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Please try again");
  expect(screen.queryByText("Conversation closed.")).toBeNull();
});
