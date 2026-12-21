import { createHash } from "node:crypto";
import { clientIp } from "@/lib/identity/auth-rate-limit";
import { createRateLimiter, rateLimitRefusal } from "./rate-limit";

// Public browsing, not purchases. Allow bursts from shared mobile networks.
const shared = createRateLimiter({ windowMs: 60_000, maxRequests: 180 });
const blocked = new Map<string, number>();
const maxEntries = 4096;
let unavailableUntil = 0;

export async function guardCatalogue(request: Request): Promise<Response | null> {
  if (request.url.length > 4096) {
    return Response.json({ error: "Request address too long." }, { status: 414, headers: { "Cache-Control": "no-store" } });
  }
  const now = Date.now();
  const key = createHash("sha256").update(`public-catalogue:${clientIp(request)}`).digest("hex");
  const until = blocked.get(key);
  if (until && until > now) return rateLimitRefusal({ allowed: false, remaining: 0, resetTime: until });
  if (until) blocked.delete(key);
  if (unavailableUntil > now) return rateLimitRefusal({ allowed: false, unavailable: true, remaining: 0, resetTime: unavailableUntil });

  // Cache denials only. Every admission still requires the shared counter.
  const result = await shared(key);
  if (result.unavailable) unavailableUntil = Date.now() + 2000;
  else if (!result.allowed) {
    if (blocked.size >= maxEntries) blocked.delete(blocked.keys().next().value!);
    blocked.set(key, Math.min(result.resetTime, Date.now() + 60_000));
  }
  return rateLimitRefusal(result);
}
