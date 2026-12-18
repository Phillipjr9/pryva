import "server-only";
import { fulfilmentIntent } from "./fulfillment";
/** Browse only: never turn an existing rental ID into a new purchase. */
export function newRentalLink(slug: string) {
  const intent = fulfilmentIntent(slug);
  const query = new URLSearchParams({ category: "numbers", rentals: "1" });
  if (intent?.kind === "rental") query.set("country", intent.country);
  return `/dashboard/services?${query}`;
}
