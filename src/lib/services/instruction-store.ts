import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { purchaseInstructions } from "@/db/schema";
import { persistentDatabaseConfigured } from "@/lib/platform/database-config";
import { guides, type GuideKey } from "./default-instructions";
import { helpLinks, layouts, type Instructions } from "./instructions";
import { ORDER_PROVIDERS } from "./order-providers";

export const channels: string[] = [...Object.values(ORDER_PROVIDERS).filter(value => value !== "preview"), "p1", "p2", "p3"];
export type Target = { kind: GuideKey; channel: string; product: string };
export const scopeOf = ({ kind, channel, product }: Target) => JSON.stringify([kind, channel, product]);
export function parseTarget(input: unknown): Target | null {
  if (!input || typeof input !== "object") return null;
  const { kind, channel, product } = input as Target;
  if (typeof kind !== "string" || !Object.hasOwn(guides, kind) || typeof channel !== "string" ||
    (channel && !channels.includes(channel)) || typeof product !== "string" || !/^[\w.:/-]{0,80}$/.test(product)) return null;
  if (kind === "wallet" && (channel || product)) return null;
  if (/^p[123]$/.test(channel) && (kind !== "accounts" || (product && !product.startsWith(channel + ":")))) return null;
  return { kind, channel, product };
}

function safeText(value: unknown, length: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= length &&
    !/[<>\p{Cc}\p{Cf}]|https?:|www\.|\b[\w-]+\.[a-z]{2,}\b|fleexa|accszone|bulkacc|resellacc|accsbulk|bitcall|foxreload|clubkonnect|supplier|vendor|reseller/iu.test(value.normalize("NFKC"));
}

export function parseContent(input: unknown, kind: GuideKey): Instructions | null {
  if (!input || typeof input !== "object") return null;
  const { title, steps, link, format } = input as Instructions;
  if (!safeText(title, 90) || !Array.isArray(steps) || steps.length < 1 || steps.length > 10 || !steps.every(step => safeText(step, 420))) return null;
  const result: Instructions = { title: title.trim(), steps: steps.map(step => step.trim()) };
  if (link !== undefined) {
    if (typeof link !== "string" || !Object.hasOwn(helpLinks, link)) return null;
    result.link = link;
  }
  if (format !== undefined) {
    if (kind !== "accounts" || !format || typeof format.layout !== "string" || !Object.hasOwn(layouts, format.layout) || ![":", "|", ";"].includes(format.separator)) return null;
    result.format = { layout: format.layout, separator: format.separator };
  }
  return result;
}

export async function readInstructions(kind: GuideKey, provider = "", slug = "", productId?: string): Promise<Instructions | undefined> {
  if (!persistentDatabaseConfigured()) return;
  const route = kind === "accounts" ? /^(p[123]):/.exec(slug)?.[1] : undefined;
  const sources = [...new Set([route, provider, ""].filter((item): item is string => item !== undefined))];
  const keys = [...new Set([productId, slug, ""])].flatMap(product => product === undefined ? [] :
    sources.map(channel => scopeOf({ kind, channel, product })));
  try {
    const rows = await db.select({ scope: purchaseInstructions.scope, content: purchaseInstructions.content })
      .from(purchaseInstructions).where(inArray(purchaseInstructions.scope, keys));
    for (const key of keys) {
      const content = parseContent(rows.find(row => row.scope === key)?.content, kind);
      if (content) return content;
    }
  } catch {
    // A missing migration or unavailable editor must never hide an order.
  }
}
