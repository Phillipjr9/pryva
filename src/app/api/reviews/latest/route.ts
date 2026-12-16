import { listPublishedReviews } from "@/lib/content/reviews";

export async function GET() {
  const reviews = await listPublishedReviews(3);
  return Response.json(reviews.map(({ rating, headline, body, productName }) =>
    ({ rating, headline, body, productName })), {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=60" },
  });
}
