import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";

import * as schema from "@/db/schema";
import { emailChangeRequests, emailVerificationTokens, users } from "@/db/schema";

const mocks = vi.hoisted(() => ({
  db: undefined as unknown,
}));

vi.mock("@/db", () => ({ get db() { return mocks.db; } }));

let pg: PGlite;
let database: PgliteDatabase<typeof schema>;
let verification: typeof import("@/lib/identity/email-verification");
let emailChange: typeof import("@/lib/identity/email-change");

const USER_ID = "11111111-2222-3333-4444-555555555555";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

beforeAll(async () => {
  pg = new PGlite();
  const files = (await readdir("migrations")).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort();
  for (const file of files) await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  database = drizzle(pg, { schema });
  mocks.db = database;
  verification = await import("@/lib/identity/email-verification");
  emailChange = await import("@/lib/identity/email-change");
}, 30_000);

afterAll(async () => {
  await pg?.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(async () => {
  vi.clearAllMocks();
  await database.execute(
    sql`TRUNCATE TABLE email_verification_tokens, email_change_requests, users CASCADE`,
  );
  await database.insert(users).values([
    {
      id: USER_ID,
      name: "Ada",
      email: "ada@example.com",
      passwordHash: "x",
      walletBalance: 0,
      emailVerifiedAt: null,
    },
  ]);
});

describe("confirmEmailVerification", () => {
  it("redeems a valid unconsumed verification token and marks user verified", async () => {
    const rawToken = "super-secret-verification-token-123456789";
    await database.insert(emailVerificationTokens).values({
      userId: USER_ID,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      usedAt: null,
    });

    const result = await verification.confirmEmailVerification(rawToken);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.userId).toBe(USER_ID);
      expect(result.firstVerification).toBe(true);
    }

    const [user] = await database.select().from(users);
    expect(user.emailVerifiedAt).toBeTruthy();

    const [tokenRow] = await database.select().from(emailVerificationTokens);
    expect(tokenRow.usedAt).toBeTruthy();
  });

  it("succeeds idempotently when the same token is clicked twice by user or email scanner", async () => {
    const rawToken = "super-secret-verification-token-123456789";
    await database.insert(emailVerificationTokens).values({
      userId: USER_ID,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      usedAt: null,
    });

    // First click:
    const firstResult = await verification.confirmEmailVerification(rawToken);
    expect(firstResult.ok).toBe(true);

    // Second click (duplicate or react double-effect / refresh):
    const secondResult = await verification.confirmEmailVerification(rawToken);
    expect(secondResult.ok).toBe(true);
    if (secondResult.ok) {
      expect(secondResult.userId).toBe(USER_ID);
      expect(secondResult.firstVerification).toBe(false);
    }
  });

  it("succeeds when user clicks an earlier unexpired token after a resend", async () => {
    const firstToken = "first-verification-token-123456789";
    const secondToken = "second-verification-token-123456789";

    // First token issued
    await database.insert(emailVerificationTokens).values({
      userId: USER_ID,
      tokenHash: hashToken(firstToken),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      usedAt: new Date(), // marked used by resend/supersede routine
    });

    // Second token issued
    await database.insert(emailVerificationTokens).values({
      userId: USER_ID,
      tokenHash: hashToken(secondToken),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      usedAt: null,
    });

    // User clicks the link from their first email in their inbox
    const result = await verification.confirmEmailVerification(firstToken);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.userId).toBe(USER_ID);
    }

    const [user] = await database.select().from(users);
    expect(user.emailVerifiedAt).toBeTruthy();

    // Clicking the second token also succeeds idempotently
    const secondResult = await verification.confirmEmailVerification(secondToken);
    expect(secondResult.ok).toBe(true);
  });

  it("rejects an expired verification token", async () => {
    const rawToken = "expired-verification-token-123456789";
    await database.insert(emailVerificationTokens).values({
      userId: USER_ID,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() - 1000),
      usedAt: null,
    });

    const result = await verification.confirmEmailVerification(rawToken);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe(verification.VERIFY_INVALID_MESSAGE);
    }
  });
});

describe("confirmEmailChange", () => {
  it("applies the new email and marks user verified", async () => {
    const rawToken = "super-secret-change-token-123456789";
    await database.insert(emailChangeRequests).values({
      userId: USER_ID,
      newEmail: "newada@example.com",
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
      consumedAt: null,
    });

    const result = await emailChange.confirmEmailChange(rawToken);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.email).toBe("newada@example.com");
      expect(result.previousEmail).toBe("ada@example.com");
    }

    const [user] = await database.select().from(users);
    expect(user.email).toBe("newada@example.com");
    expect(user.emailVerifiedAt).toBeTruthy();
  });

  it("rejects token replay once consumed", async () => {
    const rawToken = "super-secret-change-token-123456789";
    await database.insert(emailChangeRequests).values({
      userId: USER_ID,
      newEmail: "newada@example.com",
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
      consumedAt: null,
    });

    const first = await emailChange.confirmEmailChange(rawToken);
    expect(first.ok).toBe(true);

    const second = await emailChange.confirmEmailChange(rawToken);
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error).toBe(emailChange.EMAIL_CHANGE_INVALID);
    }
  });
});
