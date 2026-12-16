import Link from "next/link";
import { and, asc, eq, gt, isNull, like } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { LiveCodeCard } from "@/components/dashboard/LiveCodeCard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Current rentals" };

export default async function RentalsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireUser("/dashboard/orders/rentals");
  const page = Number((await searchParams).page ?? 1);
  const current = Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1;
  const now = new Date();
  const rows = await db.select({ id: orders.id, productName: orders.productName, planLabel: orders.planLabel,
    region: orders.region, amount: orders.amount, expiresAt: orders.expiresAt, createdAt: orders.createdAt,
    otpCode: orders.otpCode, number: orders.referenceCode }).from(orders)
    .where(and(eq(orders.userId, user.id), eq(orders.service, "numbers"), like(orders.productSlug, "rent-%"),
      eq(orders.status, "active"), isNull(orders.refundedAt), gt(orders.expiresAt, now)))
    .orderBy(asc(orders.expiresAt), asc(orders.id)).offset((current - 1) * 10).limit(11);
  const codes = rows.slice(0, 10).map(({ otpCode, number, expiresAt, createdAt, ...row }) => ({
    ...row, hasCode: !!otpCode?.trim(), expiresAt: expiresAt!.toISOString(), createdAt: createdAt.toISOString(),
    suffix: number?.replace(/\D/g, "").slice(-4),
  }));
  return <div className="grid min-w-0 gap-4">
    <h1 className="text-2xl font-semibold">Current rentals</h1>
    <p className="text-meta text-ink-2">Soonest expiry first. Open an order for message history and support.</p>
    {codes.length ? <LiveCodeCard codes={codes} initialNow={now.getTime()} rentals /> : <p>No active rentals on this page.</p>}
    <nav className="flex gap-4 text-meta font-semibold text-lav-700">
      {current > 1 && <Link href={`?page=${current - 1}`}>Previous page</Link>}
      {rows.length > 10 && <Link href={`?page=${current + 1}`}>Next page</Link>}
    </nav>
  </div>;
}
