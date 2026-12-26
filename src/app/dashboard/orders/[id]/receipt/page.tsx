import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { orders, walletTransactions } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { formatDateNigerian } from "@/lib/platform/date-utils";
import { receiptWalletSummary } from "@/lib/payments/receipt";
import { ArrowLeft, FileText } from "@/components/icons";

import { ReceiptBody } from "./ReceiptBody";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";

/** The browser's own tab and "Save as PDF" filename come from here. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Receipt · ${id.slice(0, 8).toUpperCase()}`,
    robots: { index: false, follow: false },
  };
}

export default async function OrderReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("/dashboard/orders");
  const { id } = await params;

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.userId, user.id)))
    .limit(1);
  if (!order) notFound();

  const ledger = await db.select({ type: walletTransactions.type, amount: walletTransactions.amount })
    .from(walletTransactions)
    .where(and(
      eq(walletTransactions.userId, user.id),
      eq(walletTransactions.orderId, order.id),
      inArray(walletTransactions.type, ["debit", "refund"]),
    ))
    .limit(3);
  const wallet = receiptWalletSummary(order, ledger);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`/dashboard/orders/${order.id}`}
          className="tap inline-flex items-center gap-1.5 text-meta font-bold text-ink-2 hover:text-lav-700"
        >
          <ArrowLeft width={16} height={16} aria-hidden="true" />
          <span>Back to order</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/orders/${order.id}`}
            className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-2.5 text-meta font-bold text-ink-2 shadow-xs transition-all hover:border-lav-300 hover:text-ink"
          >
            <FileText width={16} height={16} aria-hidden="true" />
            <span>Order details</span>
          </Link>
          <PrintButton />
        </div>
      </div>

      <ReceiptBody
        receipt={{
          reference: order.reference,
          productName: order.productName,
          service: order.service,
          planLabel: order.planLabel,
          region: order.region,
          duration: order.duration,
          amount: order.amount,
          status: order.status,
          createdAt: formatDateNigerian(order.createdAt, { includeTime: true }),
          wallet,
          customerName: user.name,
          customerEmail: user.email,
          refundedAt: order.refundedAt ? formatDateNigerian(order.refundedAt, { includeTime: true }) : null,
          targetLink: order.targetLink,
          quantity: order.quantity,
          generatedAt: formatDateNigerian(new Date(), { includeTime: true }),
        }}
      />
    </div>
  );
}
