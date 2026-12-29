"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Sparkle, Star } from "@/components/icons";

const CATEGORIES = [
  { id: "Feature idea", label: "💡 New feature or service request", placeholder: "What service, product or feature would you like to see added?" },
  { id: "Speed and delivery", label: "⚡ Speed & delivery improvement", placeholder: "Tell us how we can make order fulfillment or code delivery faster..." },
  { id: "Wallet or refund", label: "💳 Wallet & payment top-up", placeholder: "How can we improve the wallet, payment methods or checkout flow?" },
  { id: "Website usability", label: "🎨 App usability & design", placeholder: "What was confusing or hard to find? How can we make the interface easier to use?" },
  { id: "General suggestion", label: "💬 General advice & suggestions", placeholder: "What else should we know? How can we improve your overall experience?" },
];

const SERVICE_TAGS = [
  "Virtual numbers",
  "eSIM data",
  "Digital accounts",
  "Residential proxies",
  "Social boosts",
  "Mobile airtime / data",
  "Gift cards",
  "Wallet & payments",
  "Customer support",
  "Other",
];

const MIN_LENGTH = 10;
const MAX_LENGTH = 5000;

export function FeedbackForm({
  user,
}: {
  user: { name?: string | null; email: string };
}) {
  const router = useRouter();
  const [topic, setTopic] = useState("Feature idea");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const currentCategory = CATEGORIES.find((c) => c.id === topic) ?? CATEGORIES[0];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);

    const trimmed = message.trim();
    if (trimmed.length < MIN_LENGTH) {
      setError(`Please write at least ${MIN_LENGTH} characters so we can understand your suggestion.`);
      return;
    }

    setPending(true);

    const fullMessage = [
      selectedTag ? `[Area: ${selectedTag}]` : null,
      rating ? `[Experience Rating: ${rating}/5]` : null,
      trimmed,
    ]
      .filter(Boolean)
      .join("\n\n");

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: user.name?.trim() || "Pryva User",
          email: user.email,
          topic: `Improvement: ${topic}`,
          message: fullMessage,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "Could not send your feedback. Please try again.");
        return;
      }

      setSent(true);
      setMessage("");
      setSelectedTag(null);
      setRating(null);
      router.refresh();
    } catch {
      setError("Network hiccup. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="rounded-3xl border border-emerald-200 bg-emerald-50/80 p-6 sm:p-8 text-center sm:text-left">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 mx-auto sm:mx-0">
          <Check className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-emerald-950">Thank you for helping us improve!</h2>
        <p className="mt-2 text-sm leading-relaxed text-emerald-900 max-w-xl">
          We read every single idea and suggestion. Your feedback directly shapes what we build, which new services we integrate, and how we optimize the platform.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => {
              setSent(false);
              setError(null);
            }}
            className="btn btn-primary"
          >
            Send another suggestion
          </button>
        </div>
      </div>
    );
  }

  const trimmedLength = message.trim().length;
  const isLongEnough = trimmedLength >= MIN_LENGTH;

  return (
    <form onSubmit={submit} className="rounded-3xl border border-line bg-white p-5 sm:p-8 shadow-xs space-y-6">
      {/* Category selection */}
      <div>
        <label className="field-label block mb-2">What would you like to tell us about?</label>
        <div className="grid gap-2 sm:grid-cols-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setTopic(cat.id);
                if (error) setError(null);
              }}
              className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs font-semibold transition-all ${
                topic === cat.id
                  ? "border-lav-500 bg-lav-50/80 text-lav-950 ring-2 ring-lav-500/20 dark:bg-lav-900/40 dark:text-lav-200"
                  : "border-line bg-white/70 text-ink-2 hover:border-lav-200 hover:bg-lav-50/30"
              }`}
            >
              <span>{cat.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Relevant Service Tag */}
      <div>
        <label className="field-label block mb-2">
          Related service or area <span className="font-normal text-ink-3">(optional)</span>
        </label>
        <div className="flex flex-wrap gap-1.5">
          {SERVICE_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
              className={`rounded-full border px-3 py-1 text-micro font-semibold transition-colors ${
                selectedTag === tag
                  ? "border-ink bg-ink text-white dark:border-lav-400 dark:bg-lav-600"
                  : "border-line bg-white text-ink-2 hover:border-lav-300"
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      {/* Satisfaction Rating (Optional) */}
      <div>
        <label className="field-label block mb-1">
          How satisfied are you with PryvaLogs so far? <span className="font-normal text-ink-3">(optional)</span>
        </label>
        <div className="flex items-center gap-2 mt-2">
          {[1, 2, 3, 4, 5].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setRating(rating === val ? null : val)}
              aria-label={`${val} star${val > 1 ? "s" : ""}`}
              className={`flex h-10 w-10 items-center justify-center rounded-xl border text-sm transition-all ${
                rating && rating >= val
                  ? "border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-400"
                  : "border-line bg-white/60 text-ink-3 hover:bg-lav-50/50"
              }`}
            >
              ★
            </button>
          ))}
          {rating && (
            <span className="text-xs font-semibold text-ink-2 ml-2">
              {rating === 5 ? "⭐⭐⭐⭐⭐ Excellent" : rating === 4 ? "⭐⭐⭐⭐ Good" : rating === 3 ? "⭐⭐⭐ Average" : rating === 2 ? "⭐⭐ Needs work" : "⭐ Poor"}
            </span>
          )}
        </div>
      </div>

      {/* Feedback Message */}
      <div>
        <label htmlFor="improvement-message" className="field-label block mb-1">
          Your feedback & suggestions <span className="text-rose-500">*</span>
        </label>
        <p className="text-micro text-ink-3 mb-2">
          Be as specific as you like — what went well, what could be improved, or what new feature would make PryvaLogs great for you.
        </p>
        <textarea
          id="improvement-message"
          rows={5}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            if (error) setError(null);
          }}
          maxLength={MAX_LENGTH}
          placeholder={currentCategory.placeholder}
          className="field min-h-32 leading-relaxed"
          required
        />
        <div className="mt-1 flex items-center justify-between text-meta">
          <span className={isLongEnough ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-ink-3"}>
            {trimmedLength}/{MAX_LENGTH}
            {trimmedLength === 0
              ? ` · minimum ${MIN_LENGTH} characters`
              : !isLongEnough
                ? ` · ${MIN_LENGTH - trimmedLength} more character${MIN_LENGTH - trimmedLength === 1 ? "" : "s"} needed`
                : " · ✓ Ready"}
          </span>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-meta font-medium text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-line">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-primary"
        >
          {pending ? "Sending suggestion…" : "Send suggestion"}
        </button>
        <p className="text-micro text-ink-3 flex items-center gap-1.5">
          <Sparkle className="h-3.5 w-3.5 text-lav-600" />
          <span>Every suggestion is reviewed by our engineering and product team.</span>
        </p>
      </div>
    </form>
  );
}
