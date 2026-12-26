// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { SupportRatingCard } from "@/components/support/SupportRatingCard";

let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

beforeEach(() => {
  mockSearchParams = new URLSearchParams();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

describe("SupportRatingCard Component", () => {
  it("renders 5 star rating buttons and transcript request button", () => {
    render(
      <SupportRatingCard
        ticketId="ticket-test-123"
        status="resolved"
      />,
    );

    expect(screen.getByText("Rate your support experience")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rate 1 star" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rate 5 stars" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /email transcript/i })).toBeTruthy();
  });

  it("submits star rating when a star is clicked", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, rating: 5, feedback: null }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SupportRatingCard
        ticketId="ticket-test-123"
        status="resolved"
      />,
    );

    const fiveStarBtn = screen.getByRole("button", { name: "Rate 5 stars" });
    fireEvent.click(fiveStarBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/support/tickets/ticket-test-123/rate",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ rating: 5 }),
        }),
      );
    });

    expect(screen.getByText(/Thank you! Your 5-star rating has been recorded/i)).toBeTruthy();
  });

  it("allows submitting feedback text alongside star rating", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, rating: 4, feedback: "Great support resolution!" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SupportRatingCard
        ticketId="ticket-test-123"
        status="resolved"
      />,
    );

    const fourStarBtn = screen.getByRole("button", { name: "Rate 4 stars" });
    fireEvent.click(fourStarBtn);

    await waitFor(() => {
      expect(screen.getByText(/Thank you! Your 4-star rating has been recorded/i)).toBeTruthy();
    });

    const editBtn = screen.getByRole("button", { name: /edit feedback/i });
    fireEvent.click(editBtn);

    const feedbackInput = screen.getByPlaceholderText(/What went well or how can we improve/i);
    fireEvent.change(feedbackInput, { target: { value: "Great support resolution!" } });

    const submitBtn = screen.getByRole("button", { name: /update review|^submit rating$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/support/tickets/ticket-test-123/rate",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ rating: 4, feedback: "Great support resolution!" }),
        }),
      );
    });
  });

  it("pre-fills rating when URL query param ?rate=5 is present", () => {
    mockSearchParams = new URLSearchParams("rate=5");

    render(
      <SupportRatingCard
        ticketId="ticket-test-123"
        status="resolved"
      />,
    );

    expect(screen.getByText("Excellent & Superb!")).toBeTruthy();
  });

  it("displays low-rating recovery prompt and allows 1-click reopening with senior support", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, rating: 1, feedback: null }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, rating: 1, feedback: null, status: "escalated", priority: "urgent" }));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SupportRatingCard
        ticketId="ticket-test-123"
        status="resolved"
      />,
    );

    const oneStarBtn = screen.getByRole("button", { name: "Rate 1 star" });
    fireEvent.click(oneStarBtn);

    await waitFor(() => {
      expect(screen.getByText(/We're sorry your experience wasn't ideal/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: /reopen with senior human agent/i })).toBeTruthy();
      expect(screen.getByRole("link", { name: /chat on whatsapp/i })).toBeTruthy();
    });

    const reopenBtn = screen.getByRole("button", { name: /reopen with senior human agent/i });
    fireEvent.click(reopenBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/support/tickets/ticket-test-123/rate",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ rating: 1, reopen: true }),
        }),
      );
      expect(screen.getByText(/Conversation reopened with senior support/i)).toBeTruthy();
    });
  });

  it("requests transcript email and renders success banner", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, sentAt: "2026-12-25T12:00:00Z" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SupportRatingCard
        ticketId="ticket-test-123"
        status="resolved"
      />,
    );

    const emailTranscriptBtn = screen.getByRole("button", { name: /email transcript/i });
    fireEvent.click(emailTranscriptBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/support/tickets/ticket-test-123/transcript",
        expect.objectContaining({ method: "POST" }),
      );
    });

    expect(screen.getByText(/Full chat transcript and summary sent to your registered email address/i)).toBeTruthy();
  });
});
