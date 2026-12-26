import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminTicketControls } from "@/app/admin/(console)/support/[id]/AdminTicketControls";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

describe("AdminTicketControls", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders canned macro buttons and appends text to reply on click", () => {
    render(
      <AdminTicketControls
        ticketId="11111111-1111-1111-1111-111111111111"
        status="open"
        priority="normal"
      />,
    );

    const esimMacro = screen.getByRole("button", { name: /\+ eSIM Setup & QR/i });
    expect(esimMacro).toBeTruthy();

    const textarea = screen.getByPlaceholderText(/What the customer should read/i) as HTMLTextAreaElement;
    expect(textarea.value).toBe("");

    fireEvent.click(esimMacro);
    expect(textarea.value).toContain("We have re-verified your eSIM order");
    expect(textarea.value).toContain("Dashboard → eSIM");

    const refundMacro = screen.getByRole("button", { name: /\+ OTP Number Refund/i });
    fireEvent.click(refundMacro);
    expect(textarea.value).toContain("Virtual verification numbers that do not receive an SMS code");
  });

  it("submits reply and status update to admin API", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, status: "resolved" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AdminTicketControls
        ticketId="11111111-1111-1111-1111-111111111111"
        status="open"
        priority="normal"
      />,
    );

    const macro = screen.getByRole("button", { name: /\+ Priority Resolution Apology/i });
    fireEvent.click(macro);

    const submitBtn = screen.getByRole("button", { name: /send reply & save/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/support/11111111-1111-1111-1111-111111111111",
        expect.objectContaining({
          method: "PATCH",
          body: expect.stringContaining("apologize for the inconvenience"),
        }),
      );
    });
  });
});
