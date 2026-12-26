import { describe, expect, it, vi, beforeEach } from "vitest";

import { makeCsatDigestEmail, sendCsatDigestReport } from "@/lib/email/csat-digest-email";
import * as csatCron from "@/app/api/cron/csat-digest/route";

const mocks = vi.hoisted(() => ({
  tickets: [] as any[],
  resendSend: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => Promise.resolve(mocks.tickets),
          }),
        }),
      }),
    }),
  },
}));

vi.mock("@/lib/email/resend-config", () => ({
  resendConfigured: () => true,
}));

vi.mock("@/lib/email/contact-message-email", () => ({
  supportAlertRecipients: () => ["support-lead@example.com", "ops@example.com"],
}));

describe("CSAT Digest Email Template", () => {
  it("formats CSAT performance stats and flags 1-2 star alerts", () => {
    const payload = makeCsatDigestEmail({
      periodDays: 7,
      totalRatings: 12,
      csatAverage: 4.2,
      positiveRatings: 9,
      lowRatings: 2,
      reviews: [
        {
          ticketId: "11111111-1111-1111-1111-111111111111",
          subject: "Issue with verification code",
          rating: 1,
          feedback: "Code never arrived and I waited 20 minutes",
          createdAt: new Date(),
        },
        {
          ticketId: "22222222-2222-2222-2222-222222222222",
          subject: "Help with eSIM QR code",
          rating: 5,
          feedback: "Super fast fix!",
          createdAt: new Date(),
        },
      ],
      recipients: ["leads@example.com"],
      sender: "Pryva <support@pryvalogs.com>",
    });

    expect(payload.to).toEqual(["leads@example.com"]);
    expect(payload.subject).toContain("4.2★ avg");
    expect(payload.subject).toContain("12 reviews");
    expect(payload.subject).toContain("2 alerts");

    expect(payload.html).toContain("4.2");
    expect(payload.html).toContain("75%"); // 9/12 positive
    expect(payload.html).toContain("Code never arrived");
    expect(payload.html).toContain("/admin/support/11111111-1111-1111-1111-111111111111");

    expect(payload.text).toContain("Average CSAT: 4.2 / 5.0");
    expect(payload.text).toContain("Code never arrived");
  });

  it("handles periods with no low ratings pleasantly", () => {
    const payload = makeCsatDigestEmail({
      periodDays: 1,
      totalRatings: 5,
      csatAverage: 5.0,
      positiveRatings: 5,
      lowRatings: 0,
      reviews: [
        {
          ticketId: "33333333-3333-3333-3333-333333333333",
          subject: "Great service",
          rating: 5,
          feedback: "Everything worked smoothly",
          createdAt: new Date(),
        },
      ],
      recipients: ["leads@example.com"],
    });

    expect(payload.html).toContain("No low ratings reported in this period");
  });
});

describe("POST /api/cron/csat-digest", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "secret-cron-token";
    process.env.RESEND_API_KEY = "re_test_key";
    process.env.RESEND_FROM_EMAIL = "support@pryvalogs.com";
    mocks.tickets = [];
  });

  it("rejects unauthorized calls with 401", async () => {
    const req = new Request("https://pryvalogs.com/api/cron/csat-digest", {
      method: "POST",
      headers: { authorization: "Bearer invalid" },
    });
    const res = await csatCron.POST(req as any);
    expect(res.status).toBe(401);
  });

  it("executes CSAT digest with authorized Bearer token", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "email-123" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    mocks.tickets = [
      {
        id: "11111111-1111-1111-1111-111111111111",
        subject: "Help needed",
        rating: 5,
        feedback: "Awesome support!",
        createdAt: new Date(),
      },
    ];

    const req = new Request("https://pryvalogs.com/api/cron/csat-digest?days=7", {
      method: "POST",
      headers: { authorization: "Bearer secret-cron-token" },
    });
    const res = await csatCron.POST(req as any);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.sent).toBe(true);
    expect(body.totalRatings).toBe(1);
    expect(body.csatAverage).toBe(5);
  });
});
