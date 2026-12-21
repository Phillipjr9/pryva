import { requireAdmin } from "@/lib/identity/auth";
import { db } from "@/db";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { orderGuide } from "@/lib/services/default-instructions";
import { purchaseInstructions, orders, foxreloadQuotes } from "@/db/schema";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { channels, parseTarget, parseContent, type Target } from "@/lib/services/instruction-store";
import { InstructionEditor, type Rule } from "./InstructionEditor";

export const metadata = { title: "Purchase instructions" };
export const dynamic = "force-dynamic";

export default async function InstructionsPage() {
  await requireAdmin("/admin/instructions");
  const rules: Rule[] = [];
  const recent = new Map<string, Target>();
  let disabled = !persistentDatabaseConfigured();
  if (!disabled) {
    try {
      for (const row of await db.select().from(purchaseInstructions)) {
        const [kind, channel, product] = JSON.parse(row.scope);
        const target = parseTarget({ kind, channel, product });
        const content = target && parseContent(row.content, target.kind);
        if (target && content) rules.push({ ...target, content, revision: row.revision });
      }
    } catch { disabled = true; }
  }
  if (!disabled) {
    try {
      // Product selectors only: never load recipient details, credentials or order references.
      const rows = await db.select({ service: orders.service, productSlug: orders.productSlug, status: orders.status,
        refundedAt: orders.refundedAt, productId: foxreloadQuotes.productId })
        .from(orders).leftJoin(foxreloadQuotes, and(eq(foxreloadQuotes.orderId, orders.id), eq(foxreloadQuotes.userId, orders.userId)))
        .where(and(isNull(orders.refundedAt), inArray(orders.status, ["active", "delivered"])))
        .orderBy(desc(orders.createdAt)).limit(100);
      for (const row of rows) {
        const target = parseTarget({ kind: orderGuide(row), channel: "", product: row.productId ?? row.productSlug });
        if (target) recent.set(JSON.stringify(target), target);
      }
    } catch { /* The manual selector still works if history is unavailable. */ }
  }
  return <div className="space-y-5">
    <h1 className="text-2xl font-semibold text-ink">Purchase instructions</h1>
    <p className="max-w-3xl text-sm text-ink-2">Edit the guide customers see after purchase. Product rules take priority, then source rules, then service defaults. Changes also apply to existing eligible orders. Checkout terms stay unchanged.</p>
    {disabled && <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Preview only. Publishing requires a persistent database with migration 0048 applied.</p>}
    <InstructionEditor products={[...recent.values()]} initial={rules} channels={channels} disabled={disabled} />
  </div>;
}
