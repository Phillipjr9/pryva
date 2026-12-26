import { describe, expect, it, vi, beforeEach, afterAll, beforeAll } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { users } from "@/db/schema";
import { createTicket, getTicket } from "@/lib/support/support-tickets";

const mocks = vi.hoisted(() => ({
  db: undefined as unknown,
  user: null as { id: string; email: string; name: string } | null,
  fetch: vi.fn(),
}));

vi.mock("@/db", () => ({ get db() { return mocks.db; } }));
vi.mock("@/lib/identity/auth", () => ({
  requireAuthApi: async () => mocks.user,
}));

let pg: PGlite;
let database: PgliteDatabase<typeof schema>;
let rateRoute: typeof import("@/app/api/support/tickets/[id]/rate/route");
let transcriptRoute: typeof import("@/app/api/support/tickets/[id]/transcript/route");

const USER_1 = "11111111-1111-4111-8111-111111111111";
const USER_2 = "22222222-2222-4222-8222-222222222222";

beforeAll(async () => {
  pg = new PGlite();
  const files = (await readdir("migrations")).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort();
  for (const file of files) await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  database = drizzle(pg, { schema });
  mocks.db = database;

  rateRoute = await import("@/app/api/support/tickets/[id]/rate/route");
  transcriptRoute = await import("@/app/api/support/tickets/[id]/transcript/route");
});

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("RESEND_FROM_EMAIL", "PryvaLogs Support <support@pryvalogs.com>");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://pryvalogs.com");

  mocks.user = { id: USER_1, email: "user1@example.test", name: "User One" };

  await database.execute(sql`TRUNCATE TABLE support_messages, support_tickets, users CASCADE`);
  await database.insert(users).values([
    { id: USER_1, name: "User One", email: "user1@example.test", passwordHash: "h1", walletBalance: 1000 },
    { id: USER_2, name: "User Two", email: "user2@example.test", passwordHash: "h2", walletBalance: 1000 },
  ]);
});

function createReq(url: string, body?: unknown, headers?: Record<string, string>): NextRequest {
  const parsedUrl = new URL(url, "https://pryvalogs.com");
  return new NextRequest(parsedUrl, {
    method: "POST",
    headers: {
      host: "pryvalogs.com",
      origin: "https://pryvalogs.com",
      "content-type": "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("POST /api/support/tickets/[id]/rate", () => {
  it("rejects unauthenticated requests with 401", async () => {
    mocks.user = null;
    const req = createReq("https://pryvalogs.com/api/support/tickets/11111111-1111-1111-1111-111111111111/rate", { rating: 5 });
    const res = await rateRoute.POST(req, { params: Promise.resolve({ id: "11111111-1111-1111-1111-111111111111" }) });
    expect(res.status).toBe(401);
  });

  it("rejects invalid origin with 403", async () => {
    const req = createReq("https://pryvalogs.com/api/support/tickets/11111111-1111-1111-1111-111111111111/rate", { rating: 5 }, {
      origin: "https://evil.com",
    });
    const res = await rateRoute.POST(req, { params: Promise.resolve({ id: "11111111-1111-1111-1111-111111111111" }) });
    expect(res.status).toBe(403);
  });

  it("returns 404 if ticket belongs to another user", async () => {
    const { ticket } = await createTicket({
      userId: USER_2,
      body: "Ticket for user two",
    });

    const req = createReq(`https://pryvalogs.com/api/support/tickets/${ticket.id}/rate`, { rating: 5 });
    const res = await rateRoute.POST(req, { params: Promise.resolve({ id: ticket.id }) });
    expect(res.status).toBe(404);
  });

  it("rejects invalid rating values with 400", async () => {
    const { ticket } = await createTicket({
      userId: USER_1,
      body: "Help with numbers",
    });

    for (const invalidRating of [0, 6, -1, "abc", null]) {
      const req = createReq(`https://pryvalogs.com/api/support/tickets/${ticket.id}/rate`, { rating: invalidRating });
      const res = await rateRoute.POST(req, { params: Promise.resolve({ id: ticket.id }) });
      expect(res.status).toBe(400);
    }
  });

  it("saves a valid 1-5 star rating and optional feedback note", async () => {
    const { ticket } = await createTicket({
      userId: USER_1,
      body: "Help with WhatsApp OTP",
    });

    const req = createReq(`https://pryvalogs.com/api/support/tickets/${ticket.id}/rate`, {
      rating: 5,
      feedback: "Fast and very helpful resolution!",
    });
    const res = await rateRoute.POST(req, { params: Promise.resolve({ id: ticket.id }) });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.rating).toBe(5);
    expect(body.feedback).toBe("Fast and very helpful resolution!");

    const updated = await getTicket(ticket.id);
    expect(updated?.rating).toBe(5);
    expect(updated?.feedback).toBe("Fast and very helpful resolution!");
  });

  it("reopens and escalates ticket with urgent priority when reopen is requested on low rating", async () => {
    const { ticket } = await createTicket({
      userId: USER_1,
      body: "Need human attention",
    });

    const req = createReq(`https://pryvalogs.com/api/support/tickets/${ticket.id}/rate`, {
      rating: 1,
      feedback: "Issue was not resolved",
      reopen: true,
    });
    const res = await rateRoute.POST(req, { params: Promise.resolve({ id: ticket.id }) });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.rating).toBe(1);
    expect(body.status).toBe("escalated");
    expect(body.priority).toBe("urgent");

    const inDb = await getTicket(ticket.id);
    expect(inDb?.status).toBe("escalated");
    expect(inDb?.priority).toBe("urgent");
  });
});

describe("POST /api/support/tickets/[id]/transcript", () => {
  it("rejects unauthenticated requests with 401", async () => {
    mocks.user = null;
    const req = createReq("https://pryvalogs.com/api/support/tickets/11111111-1111-1111-1111-111111111111/transcript");
    const res = await transcriptRoute.POST(req, { params: Promise.resolve({ id: "11111111-1111-1111-1111-111111111111" }) });
    expect(res.status).toBe(401);
  });

  it("sends chat transcript email for user's ticket", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "resend_123" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { ticket } = await createTicket({
      userId: USER_1,
      body: "Need invoice copy",
    });

    const req = createReq(`https://pryvalogs.com/api/support/tickets/${ticket.id}/transcript`);
    const res = await transcriptRoute.POST(req, { params: Promise.resolve({ id: ticket.id }) });
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.sentAt).toBeDefined();

    const inDb = await getTicket(ticket.id);
    expect(inDb?.transcriptSentAt).not.toBeNull();
  });
});
