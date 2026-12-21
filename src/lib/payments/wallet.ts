import { randomBytes, randomInt } from "node:crypto";
import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  users,
  orders,
  WALLET_CREDIT_TYPES,
  WALLET_DEBIT_TYPES,
  walletTransactions,
  type WalletEntryType,
} from "@/db/schema";
import { closeMatchingRefundHold } from "@/lib/payments/refund-hold";
import { scheduleWalletEmails } from "@/lib/email/schedule-wallet-emails";

export function makeReference(prefix = "PRY"): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = randomBytes(8).toString("hex").toUpperCase();
  return `${prefix}-${stamp}${rand}`;
}

export function generateOtp(): string {
  return String(randomInt(100000, 1_000_000));
}

export type WalletEntryInput = {
  userId: string;
  amount: number;
  description: string;
  type: WalletEntryType;
  orderId?: string | null;
  reference?: string;
};

export class AccountUnavailableError extends Error {
  constructor() { super("Account is not eligible for new debits"); this.name = "AccountUnavailableError"; }
}

export class InsufficientFundsError extends Error {
  constructor(public readonly balance: number, public readonly required: number) {
    super("Insufficient wallet balance");
    this.name = "InsufficientFundsError";
  }
}

const MAX_DATABASE_INTEGER = 2_147_483_647;

function validateWalletEntry(input: WalletEntryInput, direction: "credit" | "debit"): void {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.amount > MAX_DATABASE_INTEGER) {
    throw new Error("Wallet amount must be a positive whole-naira value");
  }
  const allowed: readonly WalletEntryType[] = direction === "credit" ? WALLET_CREDIT_TYPES : WALLET_DEBIT_TYPES;
  if (!allowed.includes(input.type)) {
    throw new Error("Wallet transaction type does not match its direction");
  }
}

/**
 * Credit inside a caller-supplied transaction.
 *
 * Needed wherever the money and the reason for it have to commit together — a
 * referral that is marked paid but never credited (or credited but never marked)
 * is a payout nobody can explain. The unlocked credit path below is the same
 * arithmetic in its own transaction.
 */
export async function creditWalletInTx(tx: any, input: WalletEntryInput): Promise<number> {
  validateWalletEntry(input, "credit");

  const [updated] = await tx
    .update(users)
    .set({ walletBalance: sql`${users.walletBalance} + ${input.amount}` })
    .where(and(eq(users.id, input.userId), lte(users.walletBalance, MAX_DATABASE_INTEGER - input.amount)))
    .returning({ balance: users.walletBalance });

  if (!updated) throw new Error("User not found or wallet balance would exceed its limit");

  await tx.insert(walletTransactions).values({
    userId: input.userId,
    orderId: input.orderId ?? null,
    type: input.type,
    amount: input.amount,
    balanceAfter: updated.balance,
    description: input.description,
    reference: input.reference ?? makeReference("TOP"),
  });

  // Only full, finalized order refunds can release an order hold. Partial or
  // unrelated credits must never make an in-flight commitment spendable.
  if (input.type === "refund" && input.orderId) {
    const [order] = await tx.select({ id: orders.id }).from(orders).where(and(
      eq(orders.id, input.orderId), eq(orders.userId, input.userId),
      eq(orders.amount, input.amount), eq(orders.status, "refunded"),
    )).limit(1);
    if (order) await closeMatchingRefundHold({ tx, orderId: input.orderId, userId: input.userId, amount: input.amount });
  }

  return updated.balance;
}

export async function creditWallet(input: WalletEntryInput): Promise<number> {
  validateWalletEntry(input, "credit");
  const balance = await db.transaction((tx: any) => creditWalletInTx(tx, input));
  scheduleWalletEmails();
  return balance;
}

/**
 * Debit inside a caller-supplied transaction.
 *
 * Split out so a purchase can commit its order row and its wallet charge as one
 * unit. An order row that exists without a matching debit is worse than no row
 * at all: the automatic refund sweep credits `amount` back to the wallet without
 * ever checking that a debit happened, so a half-written row would pay out real
 * money for nothing.
 *
 * ## Availability, not balance
 *
 * The condition is `wallet_balance - wallet_reserved >= amount`, not
 * `wallet_balance >= amount`. Funds committed to an in-flight purchase
 * (`wallet_reservations`) are still *in* the balance but are not the customer's
 * to spend a second time; a route that ignored them could take the money a
 * pending order is going to settle with, and that order would then fail after the
 * supplier had already been paid. Preview data and every account with nothing
 * held behave exactly as before, because `wallet_reserved` is 0.
 */
export async function debitWalletInTx(tx: any, input: WalletEntryInput): Promise<number> {
  validateWalletEntry(input, "debit");

  const [updated] = await tx
    .update(users)
    .set({ walletBalance: sql`${users.walletBalance} - ${input.amount}` })
    .where(sql`${users.id} = ${input.userId} AND ${users.walletBalance} - ${users.walletReserved} >= ${input.amount} AND ${users.suspendedAt} IS NULL AND ${users.deletedAt} IS NULL`)
    .returning({ balance: users.walletBalance });

  if (!updated) {
    const [current] = await tx
      .select({
        balance: sql<number>`${users.walletBalance} - ${users.walletReserved}`,
        suspendedAt: users.suspendedAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (current?.suspendedAt || current?.deletedAt) throw new AccountUnavailableError();
    throw new InsufficientFundsError(current?.balance ?? 0, input.amount);
  }

  await tx.insert(walletTransactions).values({
    userId: input.userId,
    orderId: input.orderId ?? null,
    type: input.type,
    amount: input.amount,
    balanceAfter: updated.balance,
    description: input.description,
    reference: input.reference ?? makeReference("PAY"),
  });

  return updated.balance;
}

export async function debitWallet(input: WalletEntryInput): Promise<number> {
  const balance = await db.transaction(async (tx: any) => debitWalletInTx(tx, input));
  scheduleWalletEmails();
  return balance;
}
