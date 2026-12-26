// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { RentalMessages } from "@/components/dashboard/RentalMessages";
import { OrderActions } from "@/components/dashboard/OrderActions";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/dashboard/orders/1",
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RentalMessages component", () => {
  const ORDER_ID = "11111111-1111-4111-8111-111111111111";
  const FUTURE_EXPIRES = Date.now() + 86400 * 30 * 1000;

  it("fetches and displays incoming rental SMS messages on mount with OTP detection", async () => {
    const mockMessages = [
      {
        time: Date.now() - 60000,
        sender: "WhatsApp",
        text: "Your WhatsApp verification code is 849201. Do not share this code.",
      },
      {
        time: Date.now() - 120000,
        sender: "Google",
        text: "G-123456 is your Google verification code.",
      },
    ];

    vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ messages: mockMessages }),
    } as Response);

    render(<RentalMessages orderId={ORDER_ID} expires={FUTURE_EXPIRES} />);

    expect(screen.getByText(/Rental SMS Inbox/i)).toBeDefined();

    await waitFor(() => {
      expect(screen.getByText("WhatsApp")).toBeDefined();
      expect(screen.getByText("Google")).toBeDefined();
    });

    expect(screen.getByText(/Your WhatsApp verification code is 849201/i)).toBeDefined();
    expect(screen.getByText("849201")).toBeDefined();
    expect(screen.getByText("123456")).toBeDefined();
  });

  it("displays empty state when no messages have arrived yet", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ messages: [] }),
    } as Response);

    render(<RentalMessages orderId={ORDER_ID} expires={FUTURE_EXPIRES} />);

    await waitFor(() => {
      expect(screen.getByText(/No messages received yet/i)).toBeDefined();
    });

    expect(screen.getByText(/This number is active and ready to receive SMS anytime/i)).toBeDefined();
  });

  it("allows manual refresh via 'Check new messages' button", async () => {
    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ messages: [] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          messages: [
            {
              time: Date.now(),
              sender: "Telegram",
              text: "Your login code is 998877",
            },
          ],
        }),
      } as Response);

    render(<RentalMessages orderId={ORDER_ID} expires={FUTURE_EXPIRES} />);

    await waitFor(() => {
      expect(screen.getByText(/No messages received yet/i)).toBeDefined();
    });

    const refreshButton = screen.getByRole("button", { name: /Check new messages/i });
    fireEvent.click(refreshButton);

    await waitFor(() => {
      expect(screen.getByText("Telegram")).toBeDefined();
      expect(screen.getByText("998877")).toBeDefined();
    });
  });
});

describe("OrderActions countdown & rental presentation", () => {
  const ORDER_ID = "22222222-2222-4222-8222-222222222222";

  it("formats multi-day active rental countdown in readable days and hours format", () => {
    const now = Date.now();
    const expires30Days = new Date(now + (29 * 86400 + 14 * 3600) * 1000).toISOString();

    render(
      <OrderActions
        orderId={ORDER_ID}
        status="active"
        expiresAt={expires30Days}
        amount={15000}
        referenceCode="+15551234567"
        otpCode={null}
        service="numbers"
        singleNumberRefundCandidate={false}
        initialNow={now}
      />
    );

    expect(screen.getByText(/\+15551234567/)).toBeDefined();
    expect(screen.getByText(/Rental active ·/i)).toBeDefined();
    expect(screen.getByText(/29d 14h left/i)).toBeDefined();
  });

  it("formats single-use OTP countdown in minutes and seconds with delivery window label", () => {
    const now = Date.now();
    const expires15Mins = new Date(now + 14 * 60 * 1000 + 30 * 1000).toISOString();

    render(
      <OrderActions
        orderId={ORDER_ID}
        status="active"
        expiresAt={expires15Mins}
        amount={2500}
        referenceCode="+15559876543"
        otpCode={null}
        service="numbers"
        singleNumberRefundCandidate={true}
        initialNow={now}
      />
    );

    expect(screen.getByText(/Delivery window closes in/i)).toBeDefined();
    expect(screen.getByText(/14m 30s/i)).toBeDefined();
  });
});
