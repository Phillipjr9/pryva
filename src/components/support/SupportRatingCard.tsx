"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { CheckCircle, Loader2, Mail, Star } from "@/components/icons";

interface SupportRatingCardProps {
  ticketId: string;
  initialRating?: number | null;
  initialFeedback?: string | null;
  transcriptSentAt?: string | null;
  status: string;
}

const RATING_LABELS: Record<number, string> = {
  1: "Poor experience",
  2: "Fair experience",
  3: "Good / Satisfactory",
  4: "Great support",
  5: "Excellent & Superb!",
};

function SupportRatingCardInner({
  ticketId,
  initialRating = null,
  initialFeedback = null,
  transcriptSentAt = null,
  status,
}: SupportRatingCardProps) {
  const searchParams = useSearchParams();
  const [rating, setRating] = useState<number>(initialRating ?? 0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [feedback, setFeedback] = useState<string>(initialFeedback ?? "");
  const [submittingRating, setSubmittingRating] = useState(false);
  const [ratingSaved, setRatingSaved] = useState(Boolean(initialRating));
  const [ratingError, setRatingError] = useState<string | null>(null);

  const [sendingTranscript, setSendingTranscript] = useState(false);
  const [transcriptSentTime, setTranscriptSentTime] = useState<string | null>(transcriptSentAt);
  const [transcriptSuccess, setTranscriptSuccess] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  const [reopened, setReopened] = useState(false);

  // Pre-fill rating from URL param ?rate=X or ?rating=X (e.g. from email survey links)
  useEffect(() => {
    const rateParam = searchParams?.get("rate") || searchParams?.get("rating");
    if (rateParam) {
      const parsed = parseInt(rateParam, 10);
      if (parsed >= 1 && parsed <= 5 && !initialRating) {
        setRating(parsed);
      }
    }
  }, [searchParams, initialRating]);

  const handleRatingSubmit = async (selectedRating?: number, shouldReopen?: boolean) => {
    const targetRating = selectedRating ?? rating;
    if (targetRating < 1 || targetRating > 5 || submittingRating) return;

    setSubmittingRating(true);
    setRatingError(null);

    try {
      const res = await fetch(`/api/support/tickets/${ticketId}/rate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: targetRating,
          feedback: feedback.trim() || undefined,
          reopen: shouldReopen,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to save rating. Please try again.");
      }

      setRating(data.rating);
      if (data.feedback !== undefined) setFeedback(data.feedback || "");
      setRatingSaved(true);
      if (shouldReopen) {
        setReopened(true);
      }
    } catch (err) {
      setRatingError(err instanceof Error ? err.message : "Failed to save rating.");
    } finally {
      setSubmittingRating(false);
    }
  };

  const handleSendTranscript = async () => {
    if (sendingTranscript) return;
    setSendingTranscript(true);
    setTranscriptError(null);
    setTranscriptSuccess(false);

    try {
      const res = await fetch(`/api/support/tickets/${ticketId}/transcript`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to send transcript email. Please try again.");
      }

      setTranscriptSentTime(data.sentAt || new Date().toISOString());
      setTranscriptSuccess(true);
    } catch (err) {
      setTranscriptError(err instanceof Error ? err.message : "Could not send transcript.");
    } finally {
      setSendingTranscript(false);
    }
  };

  const activeStarCount = hoverRating || rating;
  const isResolvedOrClosed = status === "resolved" || status === "closed";

  return (
    <div className="grid gap-3 rounded-2xl border border-line bg-[#fffdfa] p-4 sm:p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-3">
        <div>
          <h3 className="text-[0.9375rem] font-semibold text-ink">
            {isResolvedOrClosed ? "Rate your support experience" : "Support satisfaction & transcript"}
          </h3>
          <p className="mt-0.5 text-meta text-ink-3">
            {isResolvedOrClosed
              ? "Your feedback helps us continuously improve our support and resolutions."
              : "Let us know how your issue was handled or receive a copy of this transcript in your inbox."}
          </p>
        </div>

        {/* Transcript Email Action */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSendTranscript}
            disabled={sendingTranscript}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-micro font-medium text-ink hover:border-lav-300 hover:text-lav-800 disabled:opacity-50"
            title="Send chat transcript and resolution report to your email"
          >
            {sendingTranscript ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-lav-700" />
            ) : (
              <Mail className="h-3.5 w-3.5 text-lav-700" />
            )}
            <span>{transcriptSentTime ? "Resend transcript" : "Email transcript"}</span>
          </button>
        </div>
      </div>

      {transcriptSuccess ? (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-micro text-emerald-800">
          <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Full chat transcript and summary sent to your registered email address.</span>
        </div>
      ) : transcriptSentTime ? (
        <div className="flex items-center gap-1.5 text-micro text-ink-3">
          <Mail className="h-3.5 w-3.5 text-emerald-600" />
          <span>
            Transcript delivered on{" "}
            {new Date(transcriptSentTime).toLocaleString("en-US", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      ) : null}

      {transcriptError ? (
        <p className="text-micro text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200">
          {transcriptError}
        </p>
      ) : null}

      {/* Star Rating Section */}
      <div className="pt-1">
        <div className="flex items-center gap-1 sm:gap-2">
          {[1, 2, 3, 4, 5].map((starValue) => {
            const isFilled = starValue <= activeStarCount;
            return (
              <button
                key={starValue}
                type="button"
                onClick={() => {
                  setRating(starValue);
                  if (!ratingSaved) {
                    void handleRatingSubmit(starValue);
                  }
                }}
                onMouseEnter={() => setHoverRating(starValue)}
                onMouseLeave={() => setHoverRating(0)}
                className="group p-1 text-focus rounded-lg transition-transform active:scale-95"
                aria-label={`Rate ${starValue} star${starValue > 1 ? "s" : ""}`}
              >
                <Star
                  className={`h-7 w-7 transition-colors ${
                    isFilled
                      ? "text-amber-400 group-hover:text-amber-500 drop-shadow-xs"
                      : "text-zinc-200 group-hover:text-amber-200"
                  }`}
                />
              </button>
            );
          })}

          <span className="ml-2 text-meta font-medium text-ink-2">
            {activeStarCount > 0 ? RATING_LABELS[activeStarCount] : "Select 1 to 5 stars"}
          </span>
        </div>

        {ratingSaved ? (
          <div className="mt-3 grid gap-2.5">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50/70 border border-emerald-200/60 p-2.5 text-meta text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Thank you! Your {rating}-star rating has been recorded.</span>
              </div>
              <button
                type="button"
                onClick={() => setRatingSaved(false)}
                className="text-micro font-medium text-emerald-800 underline hover:text-emerald-950"
              >
                Edit feedback
              </button>
            </div>

            {reopened ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-meta text-rose-950">
                <CheckCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Conversation reopened with senior support.</p>
                  <p className="mt-0.5 text-micro text-rose-900">
                    A senior human specialist has been assigned to review your issue with urgent priority.
                  </p>
                </div>
              </div>
            ) : rating <= 2 ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3 text-meta text-amber-950">
                <p className="font-semibold text-ink">We're sorry your experience wasn't ideal.</p>
                <p className="mt-1 text-ink-2">
                  Would you like a senior human support specialist to take over this issue immediately?
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRatingSubmit(rating, true)}
                    disabled={submittingRating}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-micro font-semibold text-white hover:bg-ink-2 disabled:opacity-50"
                  >
                    {submittingRating ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                    <span>Reopen with Senior Human Agent</span>
                  </button>
                  <a
                    href="https://wa.me/2348000000000?text=Hello%20Pryva%20Support%2C%20I%20need%20urgent%20help%20with%20my%20recent%20support%20case"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-lg bg-[#25D366] px-3 py-1.5 text-micro font-bold text-white shadow-xs hover:opacity-90"
                  >
                    Chat on WhatsApp
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-3 grid gap-2">
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="What went well or how can we improve? (Optional feedback)"
              rows={2}
              maxLength={2000}
              className="field w-full text-meta"
              disabled={submittingRating}
            />

            <div className="flex items-center justify-between gap-2">
              {ratingError ? (
                <p className="text-micro text-rose-700">{ratingError}</p>
              ) : (
                <span className="text-micro text-ink-3">Your rating helps us improve support quality.</span>
              )}

              <button
                type="button"
                onClick={() => void handleRatingSubmit()}
                disabled={submittingRating || rating < 1}
                className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-1.5 text-meta font-semibold text-white hover:bg-ink-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submittingRating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{ratingSaved ? "Update review" : "Submit rating"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function SupportRatingCard(props: SupportRatingCardProps) {
  return (
    <Suspense fallback={null}>
      <SupportRatingCardInner {...props} />
    </Suspense>
  );
}
