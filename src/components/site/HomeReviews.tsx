"use client";

import { useEffect, useState } from "react";
import type { PublicReview } from "@/lib/content/reviews";

type Review = Pick<PublicReview, "rating" | "headline" | "body" | "productName">;

export function HomeReviews() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/reviews/latest", { signal: controller.signal })
      .then(async response => {
        if (response.ok) setReviews(await response.json());
      }).catch(() => { /* Keep the public reviews link available offline. */ });
    return () => controller.abort();
  }, []);

  return (
    <section id="reviews" className="shell pb-16 sm:pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-3xl font-semibold tracking-tight text-ink">Customer reviews</h2>
        <a href="/reviews" className="tap font-semibold text-lav-700">See all reviews →</a>
      </div>
      {reviews?.length ? (
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {reviews.map(({ rating, headline, body, productName }, index) => (
            <li key={index} className="min-w-0 break-words rounded-3xl border border-line bg-white p-6">
              <span role="img" aria-label={`${rating} out of 5`} className="text-amber-500">{"★".repeat(rating)}{"☆".repeat(5 - rating)}</span>
              {headline && <h3 className="mt-3 font-semibold">{headline}</h3>}
              <blockquote className="mt-2 line-clamp-5 leading-relaxed text-ink-2">{body}</blockquote>
              <p className="mt-4 text-meta font-medium text-lav-700">Verified purchase · {productName}</p>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-ink-2">{reviews ? "No reviews published yet." : "Reviews come from customers with delivered orders."}</p>}
      <a className="tap mt-5 inline-block font-semibold text-lav-700 underline" href="/login?next=%2Fdashboard%2Freviews">Review your order</a>
    </section>
  );
}
