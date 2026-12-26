import { describe, expect, it, vi, beforeEach, afterAll, beforeAll } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { users } from "@/db/schema";
import { makeSupportTranscriptEmail, sendSupportTranscriptEmail } from "@/lib/email/support-transcript-email";
import { createTicket, addAssistantMessage, rateTicket, sendTicketTranscript, getTicket } from "@/lib/support/support-tickets";

const mocks = vi.hoisted(() => ({
  db: undefined as unknown,
  fetch: vi.fn(),
}));

vi.mock("@/db", () => ({ get db() { return mocks.db; } }));
vi.mock("@/lib/platform/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const USER_ID = "11111111-2222-3333-4444-555555555555";
let pg: PGlite;
let database: PgliteDatabase<typeof schema>;

beforeAll(async () => {
  pg = new PGlite();
  const files = (await readdir("migrations")).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort();
  for (const file of files) await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  database = drizzle(pg, { schema });
  mocks.db = database;
});

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv("RESEND_API_KEY", "re_test_key_123");
  vi.stubEnv("RESEND_FROM_EMAIL", "PryvaLogs Support <support@pryvalogs.com>");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://pryvalogs.com");

  await database.execute(sql`TRUNCATE TABLE support_messages, support_tickets, users CASCADE`);
  await database.insert(users).values({
    id: USER_ID,
    name: "Alex Customer",
    email: "alex@example.test",
    passwordHash: "hash",
    walletBalance: 5000,
  });
});

describe("Support Chat Transcript Email Generation", () => {
  it("formats transcript email with full chat history, resolution status, and star rating links", () => {
    const email = makeSupportTranscriptEmail({
      ticketId: "test-ticket-id-123",
      ticketSubject: "Wallet top-up missing",
      userName: "Alex Customer",
      userEmail: "alex@example.test",
      status: "resolved",
      resolvedAt: new Date("2026-12-25T10:30:00Z"),
      messages: [
        {
          role: "customer",
          body: "Hello, my deposit of 5,000 NGN has not reflected.",
          createdAt: new Date("2026-12-25T10:00:00Z"),
        },
        {
          role: "assistant",
          body: "I checked your account and synced your recent transaction ref PAY_123. Your balance is updated.",
          createdAt: new Date("2026-12-25T10:05:00Z"),
        },
      ],
    });

    expect(email.subject).toContain("Chat transcript");
    expect(email.subject).toContain("Wallet top-up missing");
    expect(email.html).toContain("Support chat transcript");
    expect(email.html).toContain("Resolved");
    expect(email.html).toContain("Hello, my deposit of 5,000 NGN has not reflected.");
    expect(email.html).toContain("I checked your account and synced your recent transaction");
    // Verify 1-5 star links are present
    expect(email.html).toContain("https://pryvalogs.com/dashboard/support/test-ticket-id-123?rate=1");
    expect(email.html).toContain("https://pryvalogs.com/dashboard/support/test-ticket-id-123?rate=2");
    expect(email.html).toContain("https://pryvalogs.com/dashboard/support/test-ticket-id-123?rate=3");
    expect(email.html).toContain("https://pryvalogs.com/dashboard/support/test-ticket-id-123?rate=4");
    expect(email.html).toContain("https://pryvalogs.com/dashboard/support/test-ticket-id-123?rate=5");

    // Text version checks
    expect(email.text).toContain("HOW WAS YOUR SUPPORT EXPERIENCE?");
    expect(email.text).toContain("5 Stars (Excellent):");
    expect(email.text).toContain("1 Star (Poor):");
  });

  it("escapes user input safely in transcript email HTML", () => {
    const email = makeSupportTranscriptEmail({
      ticketId: "test-escape-ticket",
      ticketSubject: "Dangerous <script>alert(1)</script> Subject",
      userName: "<b>Hacker</b>",
      userEmail: "hacker@example.test",
      status: "resolved",
      messages: [
        {
          role: "customer",
          body: "<script>alert('xss')</script> & 'quotes'",
          createdAt: new Date(),
        },
      ],
    });

    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
  });
});

describe("Support Transcript Sending & Rating DB Functions", () => {
  it("delivers transcript email and updates transcriptSentAt", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "resend_msg_123" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { ticket } = await createTicket({
      userId: USER_ID,
      body: "Need help activating my eSIM",
      subject: "eSIM activation issue",
    });

    await addAssistantMessage({
      ticketId: ticket.id,
      body: "Your profile has been refreshed and is active now.",
      trace: "{}",
      status: "resolved",
      priority: "normal",
      category: "orders",
      confidence: 0.95,
      escalated: false,
      resolved: true,
    });

    const success = await sendTicketTranscript(ticket.id, { force: true });
    expect(success).toBe(true);

    const updated = await getTicket(ticket.id);
    expect(updated?.transcriptSentAt).not.toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("records customer 1-5 star rating and feedback note", async () => {
    const { ticket } = await createTicket({
      userId: USER_ID,
      body: "How do I upgrade limits?",
    });

    const rated = await rateTicket({
      ticketId: ticket.id,
      userId: USER_ID,
      rating: 5,
      feedback: "The instant fix was fantastic!",
    });

    expect(rated).not.toBeNull();
    expect(rated?.rating).toBe(5);
    expect(rated?.feedback).toBe("The instant fix was fantastic!");

    const inDb = await getTicket(ticket.id);
    expect(inDb?.rating).toBe(5);
    expect(inDb?.feedback).toBe("The instant fix was fantastic!");
  });

  it("clamps invalid rating values to 1-5 bounds", async () => {
    const { ticket } = await createTicket({
      userId: USER_ID,
      body: "Question about invoice",
    });

    const ratedOver = await rateTicket({
      ticketId: ticket.id,
      userId: USER_ID,
      rating: 10,
    });
    expect(ratedOver?.rating).toBe(5);

    const ratedUnder = await rateTicket({
      ticketId: ticket.id,
      userId: USER_ID,
      rating: -2,
    });
    expect(ratedUnder?.rating).toBe(1);
  });
});
