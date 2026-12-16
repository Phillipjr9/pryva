import "server-only";
import { cache } from "react";
import { readControls } from "./sales-controls";
import { hiddenServices } from "./visibility";

// Request-local only: operators can change the storefront without redeploying.
export const storefrontHidden = cache(async () => hiddenServices((await readControls())?.paused ?? []));
export function hiddenResponse() {
  return Response.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
