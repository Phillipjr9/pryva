import { RecentTransactions } from "./RecentTransactions";
import type { Metadata } from "next";
import { and, count, desc, eq, sum, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, walletTransactions } from "@/db/schema";
import { requireUser } from "@/lib/identity/auth";
import { formatNaira } from "@/lib/services/catalog";
import { customerWalletDescription, walletEntryDirection, walletEntrySign } from "@/lib/payments/wallet-activity";
import { withdrawableBalance } from "@/lib/payments/withdrawable-balance";
import { openHolds } from "@/lib/payments/reservations";
import { TopUpForm } from "@/components/dashboard/TopUpForm";
import { ExportTransactionsButton } from "@/components/dashboard/ExportTransactionsButton";
import { WithdrawalDashboard } from "./WithdrawalDashboard";
import { TopUpReturn } from "./TopUpReturn";


export const metadata: Metadata = { title: "Wallet" };
export const dynamic = "force-dynamic";

export default async function WalletPage({
  searchParams,
}: {
  searchParams: Promise<{ topup?: string; reference?: string; trxref?: string }>;
}) {
  const user = await requireUser("/dashboard/wallet");
  const params = await searchParams;
  const paystackTestMode = process.env.PAYSTACK_SECRET_KEY?.trim().startsWith("sk_test_") ?? false;

  // Headline totals come from aggregates, not from the visible slice: the old
  // version summed the newest 40 rows and labelled them "in total".
  const [transactions, [creditRow], [refundRow], [spentRow], [debitCount], [source]] = await Promise.all([
    db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.userId, user.id))
      .orderBy(desc(walletTransactions.createdAt), desc(walletTransactions.id))
      .limit(40),
    db
      .select({ value: sum(walletTransactions.amount) })
      .from(walletTransactions)
      .where(
        and(eq(walletTransactions.userId, user.id), eq(walletTransactions.type, "credit")),
      ),
    db
      .select({ value: sum(walletTransactions.amount) })
      .from(walletTransactions)
      .where(and(eq(walletTransactions.userId, user.id), eq(walletTransactions.type, "refund"))),
    db
      .select({ value: sum(walletTransactions.amount) })
      .from(walletTransactions)
      .where(and(eq(walletTransactions.userId, user.id), eq(walletTransactions.type, "debit"))),
    db
      .select({ value: count() })
      .from(walletTransactions)
      .where(and(eq(walletTransactions.userId, user.id), eq(walletTransactions.type, "debit"))),
    db.select({ balance: users.walletBalance, reserved: users.walletReserved, referral: sql<number>`referral_credit_balance`, known: sql<boolean>`wallet_provenance_known` })
      .from(users).where(eq(users.id, user.id)).limit(1),
  ]);

  // Money committed to an order that has not finished yet. It is still in the
  // balance — the ledger only moves when a purchase settles — but it is not
  // spendable, which is why the headline can differ from a naive sum of history.
  const holds = await openHolds(user.id);
  const available = Math.max(0, user.walletBalance - holds.total);

  const added = Number(creditRow?.value ?? 0) + Number(refundRow?.value ?? 0);
  const spent = Number(spentRow?.value ?? 0);
  const spendCount = Number(debitCount?.value ?? 0);
  const provenanceKnown = source?.known === true && Number.isSafeInteger(source.referral) && Number.isSafeInteger(source.balance);
  const withdrawable = source ? withdrawableBalance({ balance: source.balance, reserved: source.reserved, referral: source.referral, known: provenanceKnown }) : 0;

  return (
    <div className="mx-auto grid min-w-0 w-full max-w-6xl grid-cols-1 gap-4 pb-8 sm:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-micro font-semibold uppercase tracking-[0.16em] text-lav-700">Your money, in one place</p>
          <h1 className="mt-1 text-[1.5rem] font-semibold tracking-tight text-ink sm:text-[1.7rem]">Wallet</h1>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">Fund your account, track your activity and manage withdrawals.</p>
        </div>
        <a href="#activity" className="text-meta font-semibold text-lav-700 underline underline-offset-4">View activity ↓</a>
      </header>

      {paystackTestMode && <p role="note" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[0.8125rem] leading-relaxed text-amber-900"><strong>Payment test mode.</strong> A test key cannot take real payments. Production checkout is disabled with this key; use an isolated staging database for testing.</p>}
      {!provenanceKnown && <p role="note" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[0.8125rem] text-amber-900">Your wallet funds need a source-of-funds review before withdrawal. Your balance remains available for eligible purchases and refunds. Contact support for help.</p>}
      {holds.total > 0 && <p role="note" className="rounded-2xl border border-line bg-cream/70 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-2"><strong>{formatNaira(holds.total)} is held.</strong> That money is reserved for {holds.holdCount === 1 ? "an order" : "orders"} still being completed and is not available to spend again. Once the outcome is confirmed, the hold can be settled or released.{holds.review > 0 ? " Part of it is waiting on a support check." : ""}</p>}
      {provenanceKnown && source.referral > 0 && <p role="note" className="rounded-2xl border border-lav-200 bg-lav-50 px-4 py-3 text-[0.8125rem] text-lav-900">{formatNaira(source.referral)} of your balance is nonwithdrawable referral credit. Withdrawable balance: {formatNaira(withdrawable)} before fees.</p>}
      <TopUpReturn key={`${params.topup ?? ""}:${params.reference ?? params.trxref ?? ""}`} status={params.topup} reference={params.reference ?? params.trxref} userId={user.id} testMode={paystackTestMode} />

      <section aria-label="Wallet overview" className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
        <div className="relative min-w-0 overflow-hidden rounded-[1.5rem] bg-[#241e39] p-5 text-white shadow-[0_12px_35px_rgba(40,29,67,0.16)] sm:p-6">
          <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-24 h-52 w-52 rounded-full bg-[#a489ee]/20 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between gap-3"><p className="text-micro font-semibold uppercase tracking-[0.16em] text-white/70">Available now</p><span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-micro font-semibold text-white/85">PryvaLogs wallet</span></div>
            <p className="mt-4 break-words text-[2rem] font-semibold leading-tight tracking-tight sm:text-[2.35rem]">{formatNaira(available)}</p>
            <p className="mt-1 text-meta leading-relaxed text-white/70">{holds.total > 0 ? `${formatNaira(holds.total)} held · ${formatNaira(user.walletBalance)} total balance` : "Available for eligible purchases"}</p>
            <nav aria-label="Wallet actions" className="mt-6 flex flex-wrap gap-2">
              <a href="#fund-wallet" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-4 text-[0.8125rem] font-semibold text-[#30244d] transition hover:bg-lav-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">+ Add money</a>
              <a href="#withdraw" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/25 bg-white/10 px-4 text-[0.8125rem] font-semibold text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Withdraw ↗</a>
              <a href="#activity" className="inline-flex min-h-11 items-center justify-center rounded-xl px-3 text-[0.8125rem] font-semibold text-white/85 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Activity</a>
            </nav>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <div className="min-w-0 rounded-[1.5rem] border border-line bg-[#fffdfa] p-4 sm:p-5">
            <p className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-3">Added in total</p>
            <p className="mt-3 break-words text-[1.2rem] font-semibold leading-tight text-ink sm:text-[1.4rem]">{formatNaira(added)}</p>
            <p className="mt-1 text-micro leading-relaxed text-ink-3">Credits and refunds</p>
          </div>
          <div className="min-w-0 rounded-[1.5rem] border border-line bg-[#fffdfa] p-4 sm:p-5">
            <p className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-3">Debited in total</p>
            <p className="mt-3 break-words text-[1.2rem] font-semibold leading-tight text-ink sm:text-[1.4rem]">{formatNaira(spent)}</p>
            <p className="mt-1 text-micro leading-relaxed text-ink-3">{spendCount} wallet debit{spendCount === 1 ? "" : "s"}; excludes withdrawals</p>
          </div>
        </div>
      </section>

      {/* minmax(0,…) tracks: an implicit auto track is sized to its items’
          min-content, and an unbroken transaction reference is wide enough to
          push the whole wallet past a 320px viewport. */}
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-start">
        <div id="fund-wallet" className="min-w-0 scroll-mt-24"><TopUpForm balance={user.walletBalance} userId={user.id} testMode={paystackTestMode} /></div>

        <div className="grid min-w-0 grid-cols-1 gap-4">
          <section id="activity" className="min-w-0 scroll-mt-24 rounded-[1.5rem] border border-line bg-[#fffdfa] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1rem] font-semibold">Transaction history</h2>
              <div className="flex items-center gap-2.5">
                <span className="text-micro text-ink-3">
                  {transactions.length} newest entr{transactions.length === 1 ? "y" : "ies"} · export has all
                </span>
                {transactions.length > 0 && <ExportTransactionsButton />}
              </div>
            </div>
            {transactions.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-line bg-cream/50 px-4 py-6 text-center text-[0.8125rem] text-ink-3">
                Your first top-up will show up here.
              </p>
            ) : (
              <RecentTransactions rows={transactions.map(tx => ({
                direction: walletEntryDirection(tx.type),
                searchText: `${customerWalletDescription(tx.description)} ${tx.reference}`,
                content: (
                  <div key={tx.id} className="flex min-w-0 items-start gap-3 py-3.5">
                    <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-semibold ${walletEntryDirection(tx.type) === "in" ? "bg-emerald-50 text-emerald-700" : walletEntryDirection(tx.type) === "out" ? "bg-lav-50 text-lav-700" : "bg-cream text-ink-2"}`}>{walletEntryDirection(tx.type) === "in" ? "↙" : walletEntryDirection(tx.type) === "out" ? "↗" : "•"}</span>
                    <div className="min-w-0 flex-1">
                      <p className="[overflow-wrap:anywhere] text-[0.8125rem] font-medium text-ink">{customerWalletDescription(tx.description)}</p>
                      <p className="[overflow-wrap:anywhere] text-micro text-ink-3">
                        {tx.reference} ·{" "}
                        {new Date(tx.createdAt).toLocaleString("en-NG", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`text-[0.8125rem] font-semibold ${
                          walletEntryDirection(tx.type) === "in" ? "text-emerald-600" : "text-ink-2"
                        }`}
                      >
                        {walletEntrySign(tx.type)}
                        {formatNaira(tx.amount)}
                      </p>
                      <p className="text-micro text-ink-3">Bal. {formatNaira(tx.balanceAfter)}</p>
                    </div>
                  </div>
                ),
              }))} />
            )}
          </section>

        </div>
      </div>
      <WithdrawalDashboard balance={withdrawable} userId={user.id} testMode={paystackTestMode} />
    </div>
  );
}
