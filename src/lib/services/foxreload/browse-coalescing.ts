import "server-only";
import { createHash } from "node:crypto";

// In-flight only: no stock, prices, errors or user data are cached. This is
// process-local, not a cross-instance rate limiter. Call only after auth and
// the per-user limiter, and only for supplier-wide, non-personalized reads.
const pending = new Map<string, Promise<unknown>>();
const MAX_PENDING = 200;

export function coalesceFoxreloadBrowse<T>(operation: string, args: unknown, read: () => Promise<T>): Promise<T> {
  const key = createHash("sha256").update(JSON.stringify([
    process.env.FOXRELOAD_BASE_URL?.trim() ?? "",
    process.env.FOXRELOAD_API_KEY?.trim() ?? "",
    operation, args,
  ])).digest("hex");
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  // Arbitrary search/cursor inputs must not permit an unbounded map.
  if (pending.size >= MAX_PENDING) return read();
  const result = Promise.resolve().then(read).finally(() => { pending.delete(key); });
  pending.set(key, result);
  return result;
}
