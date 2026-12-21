import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelTempMail,
  checkTempMail,
  createTempMailInbox,
  extractVerificationCode,
  isTempMailConfigured,
  TempMailError,
} from "@/lib/providers/tempmail";
import {
  activateInbox,
  createFreeInbox,
  discardInbox,
  getInboxProvider,
  isInboxConfigured,
  pollInbox,
} from "@/lib/services/email-otp/disposable-inbox";

vi.mock("@/lib/platform/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const dbState = vi.hoisted(() => ({
  calls: [] as string[],
  rows: [] as Record<string, unknown>[],
  updateResult: [] as Record<string, unknown>[],
  insertedMessages: [] as Record<string, unknown>[],
}));

vi.mock("@/db", async () => {
  const schema = await import("@/db/schema");
  const thenable = (rows: () => Record<string, unknown>[]) => ({
    then: (resolve: (value: Record<string, unknown>[]) => unknown) => Promise.resolve(rows()).then(resolve),
    limit: async (n: number) => rows().slice(0, n),
    orderBy: () => thenable(rows),
    for: async () => rows(),
  });

  const db = {
    insert: (table: unknown) => ({
      values: (val: unknown) => ({
        returning: async () => {
          const row = {
            id: "inbox-temp-1",
            ...(val as Record<string, unknown>),
            createdAt: new Date("2026-10-31T12:00:00Z"),
            discardedAt: null,
          };
          dbState.rows.push(row);
          return [row];
        },
        onConflictDoNothing: async () => {
          const items = Array.isArray(val) ? val : [val];
          dbState.insertedMessages.push(...items);
          return [];
        },
      }),
    }),
    select: () => ({
      from: (table: unknown) => ({
        where: () => thenable(() => (table === schema.inboxMessages ? dbState.insertedMessages : dbState.rows)),
      }),
    }),
    update: () => {
      dbState.calls.push("update");
      return { set: (values: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => dbState.updateResult.map((row) => ({ ...row, ...values })),
        }),
      }),
    } },
  };
  return { db: { ...db, transaction: async (callback: (tx: typeof db) => Promise<unknown>) => callback(db) } };
});

describe("extractVerificationCode", () => {
  it("extracts 6-digit codes with explicit keywords", () => {
    expect(extractVerificationCode("Your verification code", "Your verification code is 849201")).toBe("849201");
    expect(extractVerificationCode(null, "Use OTP code 482910 to login.")).toBe("482910");
    expect(extractVerificationCode("Your code is 123456", "Click here to confirm.")).toBe("123456");
  });

  it("extracts 4-digit pins and codes", () => {
    expect(extractVerificationCode("Confirm email", "Your security pin: 4920.")).toBe("4920");
    expect(extractVerificationCode("Login OTP: 8192", "")).toBe("8192");
  });

  it("extracts alphanumeric verification tokens", () => {
    expect(extractVerificationCode("Login", "Your confirmation code: AB49Z")).toBe("AB49Z");
  });

  it("extracts standalone numbers from subject when no keyword is in text", () => {
    expect(extractVerificationCode("849201 is your sign-in code", "Hello user")).toBe("849201");
  });

  it("returns null for empty or non-code messages", () => {
    expect(extractVerificationCode(null, null)).toBeNull();
    expect(extractVerificationCode("Newsletter", "Check out our weekly articles and updates!")).toBeNull();
  });
});

describe("createTempMailInbox", () => {
  it("returns only an address the upstream provider actually created", async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        "hydra:member": [{ domain: "mail.test", isActive: true }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "account-1" }), { status: 201 }));
    try {
      const inbox = await createTempMailInbox();
      expect(inbox.address).toMatch(/^pryva_[a-f0-9]+@mail\.test$/);
      expect(inbox.id).toMatch(/^mailtm:account-1:PryvaPass![a-f0-9]+$/);
      expect(inbox.domain).toBe("mail.test");
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("refuses instead of fabricating an address when both providers are down", async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 503 }));
    try {
      await expect(createTempMailInbox()).rejects.toMatchObject({
        name: "TempMailError",
        code: "TEMPMAIL_UNAVAILABLE",
        status: 503,
      });
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("is configured by default without credentials", () => {
    expect(isTempMailConfigured()).toBe(true);
  });
});

describe("checkTempMail and cancelTempMail", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    dbState.calls = [];
    dbState.rows = [];
    dbState.updateResult = [];
    dbState.insertedMessages = [];
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it.each(["mailtm:missing:", "guerrilla::user@public.test"])("does not fall back to a different provider for a malformed handle", async handle => {
    const fetch = vi.fn();
    global.fetch = fetch;
    await expect(checkTempMail(handle, "user@public.test")).rejects.toMatchObject({code: "INVALID_MAILBOX_HANDLE"});
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not report an unreadable provider response as an empty mailbox", async () => {
    global.fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({token: "token"}))
      .mockResolvedValueOnce(Response.json({unexpected: true}));
    await expect(checkTempMail("mailtm:account:pass", "user@mail.test")).rejects.toMatchObject({code: "TEMPMAIL_POLL_FAILED"});
  });

  it("polls and formats incoming Mail.tm messages with extracted codes", async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/token")) {
        return Promise.resolve({ ok: true, json: async () => ({ token: "jwt-test-token" }) });
      }
      if (url.includes("/messages") && !url.includes("/messages/")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            "hydra:member": [
              { id: "msg-1", subject: "Your code is 591024", from: { address: "auth@service.com" }, createdAt: "2026-10-31" },
            ],
          }),
        });
      }
      if (url.includes("/messages/msg-1")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            subject: "Your code is 591024",
            from: { address: "auth@service.com" },
            text: "Your verification code is 591024",
            createdAt: "2026-10-31",
          }),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    const result = await checkTempMail("mailtm:acc-123:mypassword", "test@domain.com");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({
      from: "auth@service.com",
      subject: "Your code is 591024",
      body: "Your verification code is 591024",
      code: "591024",
    });
    expect(result.code).toBe("591024");
  });

  it("preserves HTML email templates and extracts verification codes", async () => {
    const rawHtml = `<!DOCTYPE html><html><body><div style="background:#f4f4f4;padding:20px;"><h1 style="color:#333;">Welcome!</h1><p>Your verification code is <strong>928374</strong>.</p><a href="https://example.com/verify">Verify Account</a></div></body></html>`;

    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/token")) {
        return Promise.resolve({ ok: true, json: async () => ({ token: "jwt-test-token" }) });
      }
      if (url.includes("/messages") && !url.includes("/messages/")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            "hydra:member": [
              { id: "msg-html", subject: "Verify your email", from: { address: "no-reply@company.com" }, createdAt: "2026-10-31" },
            ],
          }),
        });
      }
      if (url.includes("/messages/msg-html")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            subject: "Verify your email",
            from: { address: "no-reply@company.com" },
            html: [rawHtml],
            text: "Welcome! Your verification code is 928374.",
            createdAt: "2026-10-31",
          }),
        });
      }
      return Promise.resolve({ ok: false });
    });

    const result = await checkTempMail("mailtm:acc-html:pass", "test@domain.com");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.body).toBe(rawHtml);
    expect(result.messages[0]?.code).toBe("928374");
    expect(result.code).toBe("928374");
  });

  it("polls and formats incoming Guerrilla Mail messages", async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("check_email")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            list: [
              { mail_id: "gm-42", mail_from: "verify@app.test", mail_subject: "OTP: 884422", mail_date: "2026-10-31" },
            ],
          }),
        });
      }
      if (url.includes("fetch_email")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            mail_subject: "OTP: 884422",
            mail_from: "verify@app.test",
            mail_body: "Use 884422 to confirm your account",
            mail_date: "2026-10-31",
          }),
        });
      }
      return Promise.resolve({ ok: false });
    });

    const result = await checkTempMail("guerrilla:sid-token-xyz:test@sharklasers.com");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.code).toBe("884422");
    expect(result.code).toBe("884422");
  });

  it("handles empty inboxes gracefully", async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    const result = await checkTempMail("emptyuser:1secmail.com");
    expect(result.messages).toEqual([]);
    expect(result.code).toBeNull();
  });

  it("surfaces provider failures instead of presenting them as an empty inbox", async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 }));
    await expect(checkTempMail("mailtm:account-1:secret", "user@mail.test")).rejects.toMatchObject({
      name: "TempMailError",
      code: "TEMPMAIL_POLL_FAILED",
    });
  });

  it("cancels cleanly as a no-op", async () => {
    await expect(cancelTempMail("myid:1secmail.com")).resolves.toBeUndefined();
  });
});

describe("integration with disposable-inbox lifecycle", () => {
  const originalEnv = process.env.INBOX_PROVIDER;

  beforeEach(() => {
    process.env.INBOX_PROVIDER = "tempmail";
    dbState.rows = [];
    dbState.updateResult = [];
    dbState.insertedMessages = [];
  });

  afterEach(() => {
    process.env.INBOX_PROVIDER = originalEnv;
  });

  it("selects tempmail when configured or when fleexa is not set", () => {
    expect(getInboxProvider()).toBe("tempmail");
    expect(isInboxConfigured()).toBe(true);
  });

  it("creates a free inbox via tempmail and saves to db", async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        "hydra:member": [{ domain: "mail.test", isActive: true }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "account-2" }), { status: 201 }));
    try {
      const created = await createFreeInbox("user-1");
      expect(created.address).toMatch(/^pryva_[a-f0-9]+@mail\.test$/);
      expect(created.tier).toBe("free");
      expect(created.status).toBe("active");
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("polls and stores live messages in the database", async () => {
    const activeRow = {
      id: "inbox-temp-1",
      userId: "user-1",
      provider: "tempmail",
      providerInboxId: "guerrilla:sid-token:test@sharklasers.com",
      address: "test@sharklasers.com",
      tier: "free",
      status: "active",
      createdAt: new Date(),
      discardedAt: null,
    };
    dbState.rows = [activeRow];

    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("check_email")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            list: [
              { mail_id: "gm-99", mail_from: "verify@test.com", mail_subject: "Code: 112233", mail_date: "2026-10-31" },
            ],
          }),
        });
      }
      if (url.includes("fetch_email")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            mail_subject: "Code: 112233",
            mail_from: "verify@test.com",
            mail_body: "Your confirmation code is 112233",
            mail_date: "2026-10-31",
          }),
        });
      }
      return Promise.resolve({ ok: false });
    });

    const poll = await pollInbox("user-1", "inbox-temp-1");
    expect(poll.code).toBe("112233");
    expect(poll.messages).toHaveLength(1);
    expect(poll.messages[0]?.code).toBe("112233");
    // Messages for tempmail are saved in DB
    expect(poll.stored).toBe(true);
    expect(dbState.insertedMessages).toHaveLength(1);
  });

  it.each(["discarded", "expired", "failed"])("does not reactivate a %s inbox", async status => {
    dbState.rows = [{ id: "inbox-temp-2", userId: "user-1", status, expiresAt: null, createdAt: new Date() }];
    dbState.calls = [];
    await expect(activateInbox("user-1", "inbox-temp-2")).rejects.toMatchObject({ status: 409 });
    expect(dbState.calls).not.toContain("update");
  });

  it("does not poll an inbox past its provider expiry", async () => {
    dbState.rows = [{ id: "inbox-temp-2", userId: "user-1", status: "active", tier: "free", provider: "tempmail", expiresAt: new Date(0), createdAt: new Date(), discardedAt: null }];
    const originalFetch = global.fetch;
    const fetch = vi.fn();
    global.fetch = fetch;
    try {
      expect((await pollInbox("user-1", "inbox-temp-2")).inbox.status).toBe("expired");
      expect(fetch).not.toHaveBeenCalled();
    } finally { global.fetch = originalFetch; }
  });

  it("does not deactivate an existing inbox when the new provider is down", async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue(new Response("{}", {status: 503}));
    dbState.calls = [];
    try {
      await expect(createFreeInbox("user-1")).rejects.toMatchObject({code: "TEMPMAIL_UNAVAILABLE"});
      expect(dbState.calls).not.toContain("update");
    } finally { global.fetch = originalFetch; }
  });

  it("switches and activates a saved inbox", async () => {
    const savedRow = {
      id: "inbox-temp-2",
      userId: "user-1",
      provider: "tempmail",
      providerInboxId: "guerrilla:sid-token:test2@sharklasers.com",
      address: "test2@sharklasers.com",
      tier: "free",
      status: "saved",
      createdAt: new Date(),
      discardedAt: null,
    };
    dbState.rows = [savedRow];
    dbState.updateResult = [{ ...savedRow, status: "active" }];

    const activated = await activateInbox("user-1", "inbox-temp-2");
    expect(activated.status).toBe("active");
  });

  it("discards active tempmail inboxes", async () => {
    const activeRow = {
      id: "inbox-temp-1",
      userId: "user-1",
      provider: "tempmail",
      providerInboxId: "guerrilla:sid:demologin@sharklasers.com",
      address: "demologin@sharklasers.com",
      tier: "free",
      status: "active",
      createdAt: new Date(),
      discardedAt: null,
    };
    dbState.rows = [activeRow];
    dbState.updateResult = [activeRow];

    const discarded = await discardInbox("user-1", "inbox-temp-1");
    expect(discarded.status).toBe("discarded");
  });
});
