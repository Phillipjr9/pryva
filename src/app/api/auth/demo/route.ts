import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createSession } from "@/lib/identity/auth";
import { isPreviewDatabase } from "@/lib/platform/demo-policy";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isPreviewDatabase()) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const demoEmail = "demo@pryvalogs.com";
  let [user] = await db.select().from(users).where(eq(users.email, demoEmail)).limit(1);

  if (!user) {
    const [created] = await db
      .insert(users)
      .values({
        name: "Demo Customer",
        email: demoEmail,
        passwordHash: "$2b$10$abcdefghijklmnopqrstuvwxyz1234567890",
        walletBalance: 50_000,
        emailVerifiedAt: new Date(),
      })
      .returning();
    user = created;
  }

  await createSession(user.id, request);
  const next = request.nextUrl.searchParams.get("next") || "/dashboard/services?category=numbers";
  return NextResponse.redirect(new URL(next, request.url));
}
