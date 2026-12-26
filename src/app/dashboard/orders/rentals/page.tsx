import Link from "next/link";
import { and, asc, eq, gt, isNull, like } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { LiveCodeCard } from "@/components/dashboard/LiveCodeCard";
import { Phone } from "@/components/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Current rentals" };

export default async function RentalsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireUser("/dashboard/orders/rentals");
  const page = Number((await searchParams).page ?? 1);
  const current = Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1;
  const now = new Date();
  const rows = await db.select({
    id: orders.id,
    productName: orders.productName,
    planLabel: orders.planLabel,
    region: orders.region,
    amount: orders.amount,
    expiresAt: orders.expiresAt,
    createdAt: orders.createdAt,
    otpCode: orders.otpCode,
    number: orders.referenceCode,
  }).from(orders)
    .where(and(
      eq(orders.userId, user.id),
      eq(orders.service, "numbers"),
      like(orders.productSlug, "rent-%"),
      eq(orders.status, "active"),
      isNull(orders.refundedAt),
      gt(orders.expiresAt, now),
    ))
    .orderBy(asc(orders.expiresAt), asc(orders.id))
    .offset((current - 1) * 10)
    .limit(11);

  const codes = rows.slice(0, 10).map(({ otpCode, number, expiresAt, createdAt, ...row }) => ({
    ...row,
    hasCode: !!otpCode?.trim(),
    expiresAt: expiresAt!.toISOString(),
    createdAt: createdAt.toISOString(),
    suffix: number?.replace(/\D/g, "").slice(-4),
  }));

  return (
    <div className="grid min-w-0 gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[1.75rem]">
          Active Number Rentals
        </h1>
        <p className="mt-1 text-meta text-ink-2">
          Your active virtual numbers. Rented numbers remain dedicated to you and can receive multiple SMS verification codes anytime throughout their rental period.
        </p>
      </div>

      {codes.length > 0 ? (
        <LiveCodeCard codes={codes} initialNow={now.getTime()} rentals />
      ) : (
        <div className="rounded-2xl border border-line bg-cream/40 p-8 text-center sm:p-12">
          <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-lav-100 text-lav-700">
            <Phone width={24} height={24} aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-ink">No Active Number Rentals</h2>
          <p className="mx-auto mt-1 max-w-md text-meta text-ink-3">
            You don’t have any active virtual phone number rentals right now. Rent a dedicated number for 7, 30, or 90 days to receive unlimited verification codes.
          </p>
          <div className="mt-5">
            <Link
              href="/dashboard/services?category=numbers&rentals=1"
              className="tap inline-flex min-h-11 items-center justify-center rounded-full bg-lav-700 px-6 text-meta font-bold text-white shadow-xs hover:bg-lav-800"
            >
              Rent a virtual number
            </Link>
          </div>
        </div>
      )}

      {(current > 1 || rows.length > 10) && (
        <nav className="flex gap-4 text-meta font-semibold text-lav-700">
          {current > 1 && <Link href={`?page=${current - 1}`} className="hover:underline">← Previous page</Link>}
          {rows.length > 10 && <Link href={`?page=${current + 1}`} className="hover:underline">Next page →</Link>}
        </nav>
      )}
    </div>
  );
}
