import type { Metadata } from "next";
import { and, desc, eq, inArray, sum } from "drizzle-orm";
import { db } from "@/db";
import { users, walletTransactions } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { formatDateNigerian } from "@/lib/platform/date-utils";
import { customerWalletDescription } from "@/lib/payments/wallet-activity";
import { StatementView, type StatementData } from "./StatementView";

export const metadata: Metadata = {
  title: "Account Statement",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function WalletStatementPage() {
  const user = await requireUser("/dashboard/wallet");

  const [transactions, [creditSum], [debitSum], [userRow]] = await Promise.all([
    db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.userId, user.id))
      .orderBy(desc(walletTransactions.createdAt), desc(walletTransactions.id))
      .limit(100),
    db
      .select({ value: sum(walletTransactions.amount) })
      .from(walletTransactions)
      .where(and(eq(walletTransactions.userId, user.id), inArray(walletTransactions.type, ["credit", "refund", "deposit"]))),
    db
      .select({ value: sum(walletTransactions.amount) })
      .from(walletTransactions)
      .where(and(eq(walletTransactions.userId, user.id), inArray(walletTransactions.type, ["debit", "withdrawal", "purchase"]))),
    db
      .select({ name: users.name, email: users.email, balance: users.walletBalance })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1),
  ]);

  const statement: StatementData = {
    customerName: userRow?.name || "Customer",
    customerEmail: userRow?.email || user.email,
    currentBalance: userRow?.balance || 0,
    totalCredit: Number(creditSum?.value ?? 0),
    totalDebit: Number(debitSum?.value ?? 0),
    generatedAt: formatDateNigerian(new Date(), { includeTime: true }),
    transactions: transactions.map((t) => ({
      id: t.id,
      reference: t.reference,
      type: t.type,
      amount: t.amount,
      balanceAfter: t.balanceAfter,
      description: customerWalletDescription(t.description),
      createdAt: formatDateNigerian(t.createdAt, { includeTime: false }),
    })),
  };

  return <StatementView statement={statement} />;
}
