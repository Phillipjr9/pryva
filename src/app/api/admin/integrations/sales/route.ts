import { revalidatePath } from "next/cache";
import { published, visibilitySwitch } from "@/lib/services/visibility";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { adminAuditLog, salesControls } from "@/db/schema";
import { authorizeAdminApi } from "@/lib/identity/admin-auth";
import { financialActionsUnavailable } from "@/lib/platform/financial-environment";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { isJsonRequest, readJsonWithLimit } from "@/lib/platform/request-body";
import { switches, validSwitches } from "@/lib/services/sales-controls";

const headers = { "Cache-Control": "private, no-store" };
function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers });
}

export async function POST(request: Request) {
  const access = await authorizeAdminApi(request);
  if (access.response) return access.response;
  if (financialActionsUnavailable() || !persistentDatabaseConfigured()) return error("Controls unavailable in preview.", 503);
  if (!isJsonRequest(request)) return error("Expected JSON.", 415);
  const body = await readJsonWithLimit(request, 1024).catch(() => null);
  if (!body || typeof body !== "object") return error("Invalid request.", 400);
  const { key, pause, revision } = body as Record<string, unknown>;
  if (typeof key !== "string" || !Object.hasOwn(switches, key) || typeof pause !== "boolean" ||
    typeof revision !== "string" || revision.length !== 36) return error("Invalid control.", 400);
  try {
    const updated = await db.transaction(async tx => {
      const [row] = await tx.select().from(salesControls).where(eq(salesControls.id, 1)).for("update");
      if (!row || row.revision !== revision || !validSwitches(row.paused) || row.paused.includes(key) === pause) return null;
      const paused = pause ? [...row.paused, key] : row.paused.filter(item => item !== key);
      const [saved] = await tx.update(salesControls).set({ paused, revision: randomUUID(), updatedAt: new Date() })
        .where(and(eq(salesControls.id, 1), eq(salesControls.revision, revision))).returning();
      if (!saved) return null;
      await tx.insert(adminAuditLog).values({ actorId: access.user.id, actorEmail: access.user.email,
        action: visibilitySwitch(key) ? (published(key, pause) ? "service.show" : "service.hide") : pause ? "sales.pause" : "sales.resume", targetType: "sales_control", targetId: key,
        summary: key === "emergency:signup" ? `${pause ? "Paused" : "Resumed"} new registrations.` : visibilitySwitch(key) ? `${published(key, pause) ? "Published" : "Hid"} ${key.slice(5)}.` : `${pause ? "Paused" : "Resumed"} new purchases for ${key}.` });
      return saved;
    });
    if (!updated) return error("Controls changed. Reload before making another change.", 409);
    if (visibilitySwitch(key)) {
      // The write has committed. Failed invalidation must not invite a duplicate edit.
      try { revalidatePath("/", "layout"); } catch { /* ISR also expires the public shell. */ }
    }
    return Response.json(updated, { headers });
  } catch { return error("Control update failed. Reload to verify the current state.", 503); }
}
