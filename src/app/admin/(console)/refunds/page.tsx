import { and, desc, eq, isNotNull } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { orders, referrals } from "@/db/schema";
import { overdueNumbers } from "@/lib/services/auto-refund";
import { requireAdmin } from "@/lib/identity/auth";
import { RefundsConsole } from "@/components/admin/RefundsConsole";
import { overdueNumberCount } from "@/lib/admin/overdue-number-monitor";

export const dynamic = "force-dynamic";

/**
 * Refunds an admin can act on.
 *
 * /api/admin/refunds had both a listing and a mutation and neither had a reader
 * outside the test suite, so an admin could not see or issue a refund without
 * calling the API by hand. Authorisation stays server-side here; the console
 * fetches the endpoints from the browser, which gives both of them a consumer
 * and keeps the session cookie out of any server-to-server call.
 */
export default async function AdminRefundsPage() {
  await requireAdmin();
  const reviews = await db.select({ reference: orders.reference, reward: referrals.rewardAmount })
    .from(referrals).innerJoin(orders, eq(referrals.qualifyingOrderId, orders.id))
    .where(and(eq(referrals.status, "credited"), isNotNull(orders.refundedAt)))
    .orderBy(desc(orders.refundedAt)).limit(20);
  const [overdueCount, pending] = await Promise.all([
    overdueNumberCount(),
    db.select({ id: orders.id, reference: orders.reference, checked: orders.refundCheckedAt })
      .from(orders).where(overdueNumbers()).orderBy(orders.createdAt, orders.id).limit(10),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-ink">Refunds</h1>
        <p className="mt-1 text-sm text-ink-2">
          Failed orders awaiting a refund, and refunds already issued. Refunding here credits the
          customer&rsquo;s wallet immediately.
        </p>
      </div>
      {pending.length > 0 && (
        <section className="rounded-xl border border-line p-4 text-sm">
          <h2 className="font-semibold">Overdue OTP orders · {overdueCount} total (oldest 10 shown)</h2>
          <p className="my-2 text-ink-2">No code recorded. These may include unpaid orders or review holds, and a supplier may have delivered a code. Verify delivery and payment before taking action.</p>
          {pending.map(row => (
            <div key={row.reference} className="flex flex-wrap justify-between gap-2 py-1">
              <Link href={`/admin/orders/${row.id}`} className="font-semibold text-lav-700 underline underline-offset-2">{row.reference}</Link>
              <span>{row.checked ? `Last sweep: ${row.checked.toISOString().slice(0, 16).replace("T", " ")} UTC` : "Not yet swept"}</span>
            </div>
          ))}
        </section>
      )}
      {reviews.length > 0 && <section className="rounded-xl border border-amber-300 p-4 text-sm">
        <h2 className="font-semibold">Referral review · latest 20</h2>
        <p>These orders were refunded but the reward remains credited. Check the ledger; do not deduct personal deposits.</p>
        {reviews.map(row => <p key={row.reference}>{row.reference} · {row.reward == null ? "Unknown reward" : `₦${row.reward.toLocaleString("en-NG")}`}</p>)}
      </section>}
      <RefundsConsole />
    </div>
  );
}
