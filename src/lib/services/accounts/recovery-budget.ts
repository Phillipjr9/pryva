import { createRateLimiter } from "@/lib/platform/rate-limit";

// Shared across shoppers. Leave room for the regular supplier catalogue walk.
export const accountRecoveryBudget = createRateLimiter({ windowMs: 60_000, maxRequests: 4 });
