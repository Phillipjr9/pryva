import { LOYALTY_LEVELS, type LoyaltyLevel } from "@/lib/services/loyalty-policy";

export type LoyaltyProgressData = { eligibleOrders: number; current: LoyaltyLevel; next: LoyaltyLevel | null; remaining: number };

const tierColors: Record<number, { bg: string; text: string; border: string }> = {
  1: { bg: "bg-amber-100/80", text: "text-amber-900", border: "border-amber-300" }, // Bronze
  2: { bg: "bg-slate-100", text: "text-slate-800", border: "border-slate-300" }, // Silver
  3: { bg: "bg-yellow-100", text: "text-yellow-900", border: "border-yellow-400" }, // Gold
  4: { bg: "bg-cyan-100", text: "text-cyan-900", border: "border-cyan-400" }, // Platinum
  5: { bg: "bg-purple-100", text: "text-purple-900", border: "border-purple-400" }, // Diamond VIP
};

export function LoyaltyProgress({ progress }: { progress: LoyaltyProgressData | null }) {
  if (!progress) return null;
  const start = progress.current.minimumOrders;
  const end = progress.next?.minimumOrders ?? start;
  const percentage = progress.next ? Math.min(100, Math.max(0, ((progress.eligibleOrders - start) / (end - start)) * 100)) : 100;
  const colors = tierColors[progress.current.level] ?? tierColors[1];
  const tierName = progress.current.name ?? (progress.current.level === 1 ? "Bronze" : progress.current.level === 2 ? "Silver" : progress.current.level === 3 ? "Gold" : progress.current.level === 4 ? "Platinum" : "Diamond VIP");

  return (
    <section aria-labelledby="loyalty-title" className="rounded-[1.5rem] border border-lav-200 bg-lav-50/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-micro font-bold uppercase tracking-[0.16em] text-lav-700">Tier Status & Loyalty Rewards · Preview</p>
          <div className="mt-1 flex items-center gap-2">
            <h2 id="loyalty-title" className="text-[1rem] font-semibold text-ink">
              Level {progress.current.level} of {LOYALTY_LEVELS.length} · {tierName}
            </h2>
            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-micro font-bold ${colors.bg} ${colors.text} ${colors.border}`}>
              {tierName}
            </span>
          </div>
        </div>
        <span className="rounded-full bg-white px-3 py-1 text-meta font-semibold text-ink-2">
          {progress.eligibleOrders} eligible {progress.eligibleOrders === 1 ? "order" : "orders"}
        </span>
      </div>

      <div role="progressbar" aria-label="Progress to next loyalty level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)} className="mt-3 h-2.5 overflow-hidden rounded-full bg-lav-100">
        <div className="h-full rounded-full bg-lav-600 transition-all duration-500" style={{ width: `${percentage}%` }} />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-meta text-ink-2">
        <p>
          {progress.next
            ? `${progress.remaining} more eligible ${progress.remaining === 1 ? "order" : "orders"} to Level ${progress.next.level}.`
            : "You have reached the highest level."}
        </p>
        {progress.current.perk && (
          <p className="font-semibold text-lav-800">
            Perk: {progress.current.perk}
          </p>
        )}
      </div>
      <p className="mt-1.5 text-micro leading-relaxed text-ink-3">
        Only eligible completed purchases of at least ₦500 count. Discounts are not available yet.
      </p>
    </section>
  );
}
