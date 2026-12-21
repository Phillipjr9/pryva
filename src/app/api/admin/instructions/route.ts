import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { adminAuditLog, purchaseInstructions as rules } from "@/db/schema";
import { authorizeAdminApi } from "@/lib/identity/admin-auth";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { isJsonRequest, readJsonWithLimit, RequestBodyTooLargeError } from "@/lib/platform/request-body";
import { parseTarget, parseContent, scopeOf } from "@/lib/services/instruction-store";

function reply(message: string, status: number, revision?: string) {
  return Response.json({ message, revision }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const access = await authorizeAdminApi(request);
  if (access.response) return access.response;
  if (!isJsonRequest(request)) return reply("Expected JSON.", 415);
  let raw;
  try { raw = await readJsonWithLimit(request, 20000); }
  catch (error) { return reply("Invalid request.", error instanceof RequestBodyTooLargeError ? 413 : 400); }
  const target = parseTarget(raw);
  if (!target) return reply("Check the service, source and product ID.", 400);
  const { action, revision, content } = raw as Record<string, unknown>;
  if ((action !== "publish" && action !== "remove") || (revision !== null &&
    (typeof revision !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(revision))) ||
    (action === "remove" && !revision)) return reply("Invalid edit.", 400);
  const clean = parseContent(content, target.kind);
  if (action === "publish" && !clean) return reply("Use plain text, 1–10 steps and only approved links. Remove source names or invalid fields.", 400);
  if (!persistentDatabaseConfigured()) return reply("Saving requires a persistent database.", 503);
  const scope = scopeOf(target);
  const next = randomUUID();
  try {
    const changed = await db.transaction(async tx => {
      const where = and(eq(rules.scope, scope), eq(rules.revision, revision ?? next));
      const rows = action === "remove" ? await tx.delete(rules).where(where).returning({ scope: rules.scope }) :
        revision ? await tx.update(rules).set({ revision: next, content: clean, updatedAt: new Date() }).where(where).returning({ scope: rules.scope }) :
          await tx.insert(rules).values({ scope, content: clean, revision: next }).onConflictDoNothing().returning({ scope: rules.scope });
      if (!rows.length) return false;
      await tx.insert(adminAuditLog).values({ actorId: access.user.id, actorEmail: access.user.email,
        action: `instructions.${action}`, targetType: "instructions", targetId: revision ?? next,
        summary: `${action === "publish" ? "Published" : "Removed"} ${target.kind} purchase instructions.` });
      return true;
    });
    if (!changed) return reply("This rule changed. Reload before editing again.", 409);
    return action === "remove" ? reply("Override removed.", 200) : reply("Instructions published.", 200, next);
  } catch { return reply("Save failed. Check database migrations and retry.", 503); }
}
