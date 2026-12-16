"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { formatNaira } from "@/lib/services/catalog";
import { MAX_WITHDRAWAL, MIN_WITHDRAWAL, maxWithdrawalForBalance, withdrawalFee } from "@/lib/payments/withdrawal";
import { clearTrackedWithdrawalIntent, readWithdrawalIntents, saveTrackedWithdrawalIntent, type WithdrawalIntent } from "@/lib/payments/withdrawal-intent";
import { parseWithdrawalReceipt, type WithdrawalSubmitResult } from "@/lib/payments/withdrawal-receipt";
import { useToast } from "@/components/ui/Toast";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { WithdrawalReviewDialog, type WithdrawalReview } from "@/components/dashboard/WithdrawalReviewDialog";


interface BankAccount {
  id: string;
  bankName: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  isDefault: boolean;
  /** Set when the payout name rule will refuse this account, so the list can say so up front. */
  payoutWarning?: string | null;
}

interface Withdrawal {
  id: string;
  reference: string;
  amount: number;
  fee: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: string;
  failureReason?: string;
  createdAt: string;
  processedAt?: string;
  completedAt?: string;
}

interface Bank {
  name: string;
  code: string;
}

type Tab = "withdraw" | "history" | "accounts";

const statusStyles: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700",
  processing: "bg-lav-50 text-lav-700",
  completed: "bg-emerald-50 text-emerald-700",
  failed: "bg-rose-50 text-rose-700",
  rejected: "bg-rose-50 text-rose-700",
};

const statusLabels: Record<string, string> = {
  pending: "Queued",
  processing: "Sent to bank",
  completed: "Paid out",
  failed: "Failed — refunded",
  rejected: "Rejected — refunded",
};

function StatusPill({ status, testMode }: { status: string; testMode: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-micro font-semibold ${
        statusStyles[status] ?? "bg-lav-50 text-lav-700"
      }`}
    >
      {testMode && status === "completed" ? "Test complete" : statusLabels[status] ?? status}
    </span>
  );
}

/**
 * Money leaving the wallet.
 *
 * Previously this rendered its own purple gradient balance card, gray tabs and
 * default form controls — a different design system from the rest of the
 * dashboard, and a second, independently-fetched copy of a balance the page
 * already shows. Now it uses the shell's cards, one set of controls and the
 * wallet page's balance, which it receives as a prop.
 */
export function WithdrawalDashboard({ balance, userId, testMode = false }: { balance: number; userId: string; testMode?: boolean }) {
  const { addToast } = useToast();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>("withdraw");
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [historyState, setHistoryState] = useState<"loading" | "ready" | "error">("loading");
  const [bankState, setBankState] = useState<"loading" | "ready" | "error">("loading");
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState<number | null>(null);
  const [historyPages, setHistoryPages] = useState(0);
  const historyRequest = useRef(0);
  const [pendingIntents, setPendingIntents] = useState<WithdrawalIntent[]>([]);
  const [review, setReview] = useState<WithdrawalReview | null>(null);
  const [recoveryState, setRecoveryState] = useState<"loading" | "ready" | "unavailable">("loading");
  /**
   * The payout route's email-verification refusal.
   *
   * "Review requests or retry" is the right advice for an unknown outcome, but it
   * is useless here: retrying changes nothing until the address is verified, and
   * the customer has just been told no money moved. This keeps the reason on the
   * page next to the link that fixes it, instead of a toast that disappears.
   */
  const [emailVerificationNotice, setEmailVerificationNotice] = useState<string | null>(null);
  const intentKey = `pryva.withdrawal.pending.v1.${userId}`;
  const sending = useRef(false);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [amount, setAmount] = useState("");
  const [chosenBankAccountId, setSelectedBankAccountId] = useState("");
  const selectedBankAccountId = bankAccounts.some((account) => account.id === chosenBankAccountId)
    ? chosenBankAccountId
    : (bankAccounts.find((account) => account.isDefault) ?? bankAccounts[0])?.id ?? "";

  const [bankSearch, setBankSearch] = useState("");
  const matchingBanks = banks.filter(bank => bank.name.toLowerCase().includes(bankSearch.trim().toLowerCase()));
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [verifyingAccount, setVerifyingAccount] = useState(false);
  // A toast disappears in a few seconds; a disabled Save button does not. Without
  // this the only trace of why verification failed was gone before the user
  // looked back at the form, which reads as a broken button.
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Load once on mount. The fetchers are intentionally not dependencies: they
  // reset loading state and would re-run on every render.
  useEffect(() => {
    fetchBankAccounts();
    fetchWithdrawalHistory();
    fetchBanks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function restore() {
      try {
        setPendingIntents(readWithdrawalIntents(window.localStorage, intentKey));
        setRecoveryState("ready");
      } catch {
        // Without durable, readable recovery state we cannot safely start a new
        // request: its response could be lost and repeated after a reload.
        setRecoveryState("unavailable");
      }
    }
    restore();
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === intentKey || event.key.startsWith(`${intentKey}.`)) restore(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [intentKey]);

  async function fetchBankAccounts() {
    // A failure used to be indistinguishable from "no accounts yet": the empty
    // list looked like the customer had never added one, and its CTA invited a
    // duplicate. The state is explicit so the panel can say which it is.
    setBankState("loading");
    try {
      const response = await fetch("/api/wallet/bank-accounts");
      const data = await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.bankAccounts)) throw new Error("Unavailable");
      setBankAccounts(data.bankAccounts);
      setBankState("ready");
    } catch (error) {
      console.error("Failed to fetch bank accounts:", error);
      setBankState("error");
    } finally {
      setLoaded(true);
    }
  }

  async function fetchWithdrawalHistory(page = 1) {
    const request = ++historyRequest.current;
    setHistoryPage(page);
    setHistoryState("loading");
    try {
      const url = page === 1 ? "/api/wallet/withdraw/history" : `/api/wallet/withdraw/history?page=${page}`;
      const response = await fetch(url, { cache: "no-store" });
      const data = await response.json();
      const pagination = data?.pagination;
      if (!response.ok || !data.ok || !Array.isArray(data.withdrawals) ||
          !pagination || pagination.page !== page || !Number.isSafeInteger(pagination.total) || pagination.total < 0 ||
          !Number.isSafeInteger(pagination.totalPages) || pagination.totalPages < 0) throw new Error("History unavailable");
      if (request !== historyRequest.current) return;
      // A stale last page can disappear; return to the newest page rather than
      // calling a non-empty history empty.
      if (page > 1 && page > pagination.totalPages) {
        await fetchWithdrawalHistory();
        return;
      }
      setWithdrawals(data.withdrawals);
      setHistoryTotal(pagination.total);
      setHistoryPages(pagination.totalPages);
      setHistoryState("ready");
    } catch {
      if (request === historyRequest.current) setHistoryState("error");
    }
  }

  async function fetchBanks() {
    try {
      const response = await fetch("/api/wallet/banks");
      const data = await response.json();
      if (data.ok) setBanks(data.banks);
    } catch (error) {
      console.error("Failed to fetch banks:", error);
    }
  }

  async function verifyAccount() {
    if (!bankCode || !accountNumber || accountNumber.length !== 10) {
      addToast({ type: "error", message: "Please enter a valid bank and 10-digit account number" });
      return;
    }

    setVerifyingAccount(true);
    setAccountName("");
    setVerifyError(null);
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 20_000);

    try {
      const response = await fetch("/api/wallet/verify-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankCode, accountNumber }),
        signal: abort.signal,
      });
      const data = await response.json();

      if (response.ok && data.ok === true && typeof data.accountName === "string" && data.accountName.trim()) {
        setAccountName(data.accountName);
        addToast({ type: "success", message: "Account verified" });
      } else {
        const message = typeof data.error === "string" && data.error.trim()
          ? data.error
          : "Failed to verify account";
        setVerifyError(message);
        addToast({ type: "error", message });
      }
    } catch {
      const message = "Could not reach bank verification. Check the details and try again.";
      setVerifyError(message);
      addToast({ type: "error", message });
    } finally {
      window.clearTimeout(timeout);
      setVerifyingAccount(false);
    }
  }

  async function addBankAccount() {
    if (!bankCode || !accountNumber || !accountName) {
      addToast({ type: "error", message: "Please complete all fields" });
      return;
    }

    setLoading(true);
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 20_000);
    try {
      const response = await fetch("/api/wallet/bank-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankCode,
          accountNumber,
          expectedAccountName: accountName,
          setDefault: bankAccounts.length === 0,
        }),
        signal: abort.signal,
      });
      const data = await response.json();

      if (response.ok && data.ok) {
        // Saved but unpairable is a real outcome: say so now, and let the list
        // keep saying it rather than flashing past in a toast.
        const warning = typeof data.payoutWarning === "string" && data.payoutWarning.trim() ? data.payoutWarning : null;
        addToast({
          type: warning ? "warning" : "success",
          message: warning ?? "Bank account added",
          duration: warning ? 9_000 : undefined,
        });
        setBankCode("");
        setBankSearch("");
        setAccountNumber("");
        setAccountName("");
        fetchBankAccounts();
      } else {
        if (response.status === 409) setAccountName("");
        addToast({ type: "error", message: data.error || "Failed to add bank account" });
      }
    } catch {
      addToast({ type: "error", message: "Failed to add bank account" });
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  }

  async function deleteBankAccount(accountId: string) {
    if (!confirm("Remove this bank account? Payouts already in progress are not affected.")) {
      return;
    }

    try {
      const response = await fetch(`/api/wallet/bank-accounts?id=${accountId}`, { method: "DELETE" });
      const data = await response.json();

      if (data.ok) {
        addToast({ type: "success", message: "Bank account removed" });
        if (selectedBankAccountId === accountId) setSelectedBankAccountId("");
        fetchBankAccounts();
      } else {
        addToast({ type: "error", message: data.error || "Failed to remove bank account" });
      }
    } catch {
      addToast({ type: "error", message: "Failed to remove bank account" });
    }
  }

  async function sendWithdrawalIntent(intent: WithdrawalIntent): Promise<WithdrawalSubmitResult> {
    if (sending.current) return { ok: false, message: "A request is already being checked. Review Requests before trying again." };
    sending.current = true;
    setLoading(true);
    setEmailVerificationNotice(null);
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 20_000);
    try {
      const response = await fetch("/api/wallet/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(intent),
        signal: abort.signal,
      });
      const data: unknown = await response.json();
      const receipt = response.ok ? parseWithdrawalReceipt(data, intent) : null;
      if (receipt) {
        try {
          clearTrackedWithdrawalIntent(window.localStorage, intentKey, intent.requestId);
          setPendingIntents(readWithdrawalIntents(window.localStorage, intentKey));
        } catch {
          setRecoveryState("unavailable");
        }
        addToast({
          // The receipt carries the truth, not the HTTP status: a payout that the
          // provider refused has already been refunded, and telling the customer
          // "sent" would be wrong in the one case that matters most.
          type: receipt.status === "failed" || receipt.status === "rejected" ? "error" : "success",
          message: receipt.replayed
            ? "Existing withdrawal request found"
            : receipt.status === "failed" || receipt.status === "rejected"
              ? "Payout could not be sent — the amount and fee are back in your wallet"
              : receipt.status === "completed"
                ? "Payout sent and confirmed"
                : receipt.status === "processing"
                  ? "Payout sent to your bank; it is not settled until the bank confirms"
                  : "Withdrawal request recorded and queued",
        });
        setAmount("");
        setSelectedBankAccountId("");
        setActiveTab("history");
        void fetchWithdrawalHistory();
        router.refresh();
        return { ok: true, receipt };
      }
      // A later error can follow an earlier lost response. Retain the original
      // key even for a 4xx until the request is reviewed or reconciled.
      const error = data && typeof data === "object" && !Array.isArray(data) && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error.slice(0, 240) : "The request response could not be confirmed.";

      // Nothing was written and nothing was debited, so there is no request to
      // review: the answer is "verify your email", said once, where it can be acted on.
      if (data && typeof data === "object" && !Array.isArray(data) && (data as { code?: unknown }).code === "EMAIL_UNVERIFIED") {
        setEmailVerificationNotice(error);
        addToast({ type: "error", message: error });
        return { ok: false, message: error };
      }
      const message = `${error} Review requests or retry the original request before starting another.`;
      setActiveTab("history");
      void fetchWithdrawalHistory();
      router.refresh();
      addToast({ type: "error", message });
      return { ok: false, message };
    } catch {
      const message = "Withdrawal outcome is unconfirmed. Review requests or retry the original request before starting another.";
      setActiveTab("history");
      void fetchWithdrawalHistory();
      router.refresh();
      addToast({ type: "error", message });
      return { ok: false, message };
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
      sending.current = false;
    }
  }

  function openWithdrawalReview() {
    const withdrawAmount = Number(amount);
    if (!Number.isSafeInteger(withdrawAmount) || withdrawAmount < MIN_WITHDRAWAL || withdrawAmount > MAX_WITHDRAWAL) {
      addToast({ type: "error", message: "Enter a whole-naira amount between ₦1,000 and ₦5,000,000" });
      return;
    }
    const fee = withdrawalFee(withdrawAmount);
    if (withdrawAmount + fee > balance) {
      addToast({ type: "error", message: "The amount plus fee exceeds your available balance" });
      return;
    }
    const account = bankAccounts.find((value) => value.id === selectedBankAccountId);
    if (!account) { addToast({ type: "error", message: "Choose a bank account first" }); return; }
    setReview({ amount: withdrawAmount, fee, bankAccountId: account.id, bankName: account.bankName, accountNumber: account.accountNumber, accountName: account.accountName });
  }

  async function requestWithdrawal(details: WithdrawalReview): Promise<WithdrawalSubmitResult> {
    if (sending.current || recoveryState !== "ready") return { ok: false, message: "Withdrawal recovery is unavailable. Review Requests before trying again." };
    if (!Number.isSafeInteger(details.amount) || details.amount < MIN_WITHDRAWAL || details.amount > MAX_WITHDRAWAL ||
        details.fee !== withdrawalFee(details.amount) || details.amount + details.fee > balance || !bankAccounts.some((account) => account.id === details.bankAccountId)) {
      setActiveTab("history");
      return { ok: false, message: "The withdrawal details are no longer valid. Check your balance and bank account before trying again." };
    }
    try {
      const existing = readWithdrawalIntents(window.localStorage, intentKey);
      if (existing.length) {
        setPendingIntents(existing);
        setActiveTab("history");
        return { ok: false, message: "Resolve your previous request before starting a new one." };
      }
      const intent: WithdrawalIntent = { requestId: crypto.randomUUID(), amount: details.amount, bankAccountId: details.bankAccountId };
      // Save before the request leaves the browser; separate keys prevent one
      // tab from overwriting another tab's uncertain request.
      saveTrackedWithdrawalIntent(window.localStorage, intentKey, intent);
      setPendingIntents(readWithdrawalIntents(window.localStorage, intentKey));
      return await sendWithdrawalIntent(intent);
    } catch {
      setRecoveryState("unavailable");
      setActiveTab("history");
      return { ok: false, message: "Withdrawal recovery storage is unavailable. Check your requests or contact support before trying again." };
    }
  }

  function abandonIntent(intent: WithdrawalIntent) {
    if (historyState !== "ready" || loading) return;
    if (!confirm("Only clear this recovery record after checking your withdrawal history and, if needed, confirming with support that the original request is not still in flight. Clearing it does not cancel a submitted withdrawal. Continue?")) return;
    try {
      clearTrackedWithdrawalIntent(window.localStorage, intentKey, intent.requestId);
      const remaining = readWithdrawalIntents(window.localStorage, intentKey);
      setPendingIntents(remaining);
      if (!remaining.length) setActiveTab("withdraw");
    } catch {
      setRecoveryState("unavailable");
      addToast({ type: "error", message: "Could not clear the recovery record. Contact support." });
    }
  }

  /**
   * The CTA for a customer with no accounts.
   *
   * It used to be a link to `#bank-accounts`, but that panel is only rendered
   * while the Bank accounts tab is active — so on the Withdraw tab the link had
   * no target and pressing "Add a bank account" did nothing at all. Switch the
   * tab first, then bring the panel into view on the next frame.
   */
  function openAccountsTab() {
    setActiveTab("accounts");
    window.requestAnimationFrame(() => {
      document.getElementById("bank-accounts")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  const maxPayout = maxWithdrawalForBalance(balance);
  const enteredAmount = Number(amount);
  const validEnteredAmount = Number.isSafeInteger(enteredAmount) && enteredAmount >= MIN_WITHDRAWAL && enteredAmount <= MAX_WITHDRAWAL;
  const fee = validEnteredAmount ? withdrawalFee(enteredAmount) : 0;

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "withdraw", label: "Withdraw" },
    { key: "history", label: `Requests${historyTotal !== null ? ` (${historyTotal})` : ""}` },
    { key: "accounts", label: `Bank accounts${bankAccounts.length ? ` (${bankAccounts.length})` : ""}` },
  ];

  return (
    <section id="withdraw" className="grid gap-3 scroll-mt-24">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[1rem] font-semibold">Withdraw to your bank</h2>
          <p className="mt-0.5 text-[0.8125rem] text-ink-2">
            {testMode
              ? "Test requests do not make real payouts; Paystack test transfers settle in its sandbox."
              : "Payouts are sent to your bank immediately through Paystack Transfers. If a transfer cannot be sent, the amount and fee return to your wallet automatically."}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/70 px-2.5 py-1 text-micro text-ink-3">
           {formatNaira(balance)} withdrawable before fees
        </span>
      </div>

      {emailVerificationNotice ? (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[0.8125rem] leading-relaxed text-amber-900">
          {emailVerificationNotice}{" "}
          <a href="/verify-email" className="font-semibold underline">
            Verify your email
          </a>
        </div>
      ) : null}

      <div className="flex gap-1.5 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            aria-pressed={activeTab === tab.key}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-meta font-semibold transition-colors ${
              activeTab === tab.key
                ? "border-ink bg-ink text-white"
                : "border-line bg-white/70 text-ink-2 hover:border-lav-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "withdraw" && (
        <div className="card p-4 sm:p-5">
          {bankState === "loading" ? (
            <p className="text-sm text-ink-2">Loading your bank accounts…</p>
          ) : bankState === "error" ? (
            <div role="alert" className="text-sm text-rose-700">
              Your bank accounts could not be loaded, so a payout cannot be started safely.{" "}
              <button type="button" className="font-semibold underline" onClick={() => void fetchBankAccounts()}>Retry</button>
            </div>
          ) : bankAccounts.length === 0 ? (
            <EmptyState
              title="Add a bank account first"
              body="Add a Nigerian bank account and check the resolved account name carefully before requesting a payout."
              action={{ label: "Add a bank account", onClick: openAccountsTab }}
              className="!border-0 !bg-transparent !py-6"
            />
          ) : (
            <div className="grid gap-3.5">
              <div>
                <label htmlFor="withdraw-amount" className="field-label">
                  Amount to withdraw
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[0.875rem] text-ink-3">
                    ₦
                  </span>
                  <input
                    id="withdraw-amount"
                    type="number"
                    inputMode="numeric"
                    min={MIN_WITHDRAWAL}
                    max={maxPayout}
                    step="1"
                    placeholder="0"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    className="field !pl-8"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {[5000, 10000, 25000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(String(preset))}
                      disabled={preset > maxPayout}
                      className="rounded-full border border-line bg-white px-2.5 py-1 text-micro font-semibold text-ink-2 hover:border-lav-200 disabled:opacity-40"
                    >
                      {formatNaira(preset)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAmount(String(maxPayout))}
                    disabled={maxPayout < MIN_WITHDRAWAL}
                    className="rounded-full bg-lav-50 px-2.5 py-1 text-micro font-semibold text-lav-800 disabled:opacity-40"
                  >
                    Maximum payout {formatNaira(maxPayout)}
                  </button>
                </div>
                <p className="mt-1.5 text-meta text-ink-3">
                  Minimum ₦1,000 · a 1% fee applies above ₦5,000 and is deducted in addition to the payout.
                </p>
                {validEnteredAmount && (
                  <p className="mt-1 text-meta text-ink-2">
                    Bank payout {formatNaira(enteredAmount)} · Fee {formatNaira(fee)} · Wallet deduction {formatNaira(enteredAmount + fee)}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="withdraw-bank" className="field-label">
                  Pay out to
                </label>
                <select
                  id="withdraw-bank"
                  value={selectedBankAccountId}
                  onChange={(event) => setSelectedBankAccountId(event.target.value)}
                  className="field"
                >
                  <option value="">Choose a bank account</option>
                  {bankAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.bankName} · {account.accountNumber} ({account.accountName})
                      {account.payoutWarning ? " — payouts blocked" : ""}
                    </option>
                  ))}
                </select>
                <p className="mt-2 rounded-xl border border-lav-200 bg-lav-50 px-3 py-2.5 text-meta leading-relaxed text-lav-800">
                  Withdrawals are checked against the profile name recorded with your first completed top-up or an approved payout name. This name check does not verify who made the payment. If your bank shows a fuller or surname-first version of your name, contact support for a payout-name review before withdrawing.
                </p>
              </div>

              {recoveryState === "unavailable" && <p role="alert" className="text-sm text-rose-700">Withdrawal recovery storage is unavailable or unreadable. Contact support before starting a new request.</p>}
              {pendingIntents.length > 0 && <p role="alert" className="text-sm text-rose-700">Your previous request needs attention. Open the Requests tab to retry the original request or review it with support.</p>}
              <button
                type="button"
                onClick={openWithdrawalReview}
                disabled={loading || recoveryState !== "ready" || pendingIntents.length > 0 || !amount || !selectedBankAccountId}
                className="btn btn-primary w-full !py-3 !text-[0.8125rem] disabled:opacity-50"
              >
                {loading ? (
                  <>
                     Requesting…
                  </>
                ) : (
                  <>
                     Review withdrawal
                  </>
                )}
              </button>

              <p className="flex items-start gap-2 rounded-xl bg-lav-50 px-3 py-2.5 text-meta leading-relaxed text-lav-800">

                No approval step: your payout is sent as soon as you confirm. “Sent to bank” means the provider accepted it; the status changes to
                “Paid out” when the bank confirms, and a transfer that fails is refunded to your wallet.
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === "history" && (
        <div className="card p-4 sm:p-5">
          {pendingIntents.map((intent) => (
            <div key={intent.requestId} role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Your {formatNaira(intent.amount)} request may already be recorded. Request ID: {intent.requestId}. Retrying uses this same ID and will not create a second withdrawal for it. If the original was never recorded, retrying may submit it.
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                <button type="button" disabled={loading || recoveryState !== "ready"} className="font-semibold underline disabled:opacity-50" onClick={() => void sendWithdrawalIntent(intent)}>Retry original request</button>
                {historyState === "ready" && <button type="button" disabled={loading} className="font-semibold underline disabled:opacity-50" onClick={() => abandonIntent(intent)}>Clear after reconciliation</button>}
              </div>
            </div>
          ))}
          {historyState === "loading" ? (
            <p className="text-sm text-ink-2">Loading withdrawal requests…</p>
          ) : historyState === "error" ? (
            <div role="alert" className="text-sm text-rose-700">Requests could not be loaded. <button type="button" className="font-semibold underline" onClick={() => void fetchWithdrawalHistory(historyPage)}>Retry</button></div>
          ) : withdrawals.length === 0 ? (
            <EmptyState
              title="No withdrawal requests yet"
              body="Once you request a payout it appears here with its reference and status."
              action={{ label: "Request a withdrawal", onClick: () => setActiveTab("withdraw") }}
              className="!border-0 !bg-transparent !py-6"
            />
          ) : (
            <div className="grid gap-2">
              <p className="text-xs text-ink-3">Showing {withdrawals.length} of {historyTotal} requests · Page {historyPage} of {historyPages}</p>
              {withdrawals.map((withdrawal) => (
                <div
                  key={withdrawal.id}
                  className="rounded-xl border border-line bg-white px-3.5 py-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[0.875rem] font-semibold text-ink">
                        {formatNaira(withdrawal.amount)}
                      </p>
                      <p className="[overflow-wrap:anywhere] text-meta text-ink-2">
                        {withdrawal.bankName} · {withdrawal.accountNumber}
                      </p>
                    </div>
                    <StatusPill status={withdrawal.status} testMode={testMode} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-ink-3">
                    <span>Ref {withdrawal.reference}</span>
                    {withdrawal.fee > 0 && <span>Fee {formatNaira(withdrawal.fee)}</span>}
                    <span>
                      {new Date(withdrawal.createdAt).toLocaleDateString("en-NG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                  {withdrawal.failureReason && (
                    <p className="mt-1.5 flex items-start gap-1.5 text-meta text-rose-600">

                      {withdrawal.failureReason}
                    </p>
                  )}
                </div>
              ))}
              {historyPages > 1 && <nav aria-label="Withdrawal request pages" className="flex flex-wrap items-center gap-3 text-meta font-semibold text-lav-700">
                {historyPage > 1 && <button type="button" className="min-h-11 hover:underline" onClick={() => void fetchWithdrawalHistory(historyPage - 1)}>Newer requests</button>}
                {historyPage < historyPages && <button type="button" className="min-h-11 hover:underline" onClick={() => void fetchWithdrawalHistory(historyPage + 1)}>Older requests</button>}
              </nav>}
            </div>
          )}
        </div>
      )}

      {activeTab === "accounts" && (
        <div id="bank-accounts" className="grid gap-3 lg:grid-cols-2">
          <div className="card p-4 sm:p-5">
            <p className="text-[0.9375rem] font-semibold">Add a bank account</p>
            <p className="mt-0.5 text-meta text-ink-2">
              We verify the name on the account before saving it.
            </p>

            <div className="mt-3.5 grid gap-3">
              <div>
                {banks.length > 10 && (
                  <label className="mb-3 block text-meta font-semibold text-ink">Find a bank
                    <input type="search" className="field mt-1 block font-normal" placeholder="Search by bank name"
                      value={bankSearch} disabled={verifyingAccount || loading}
                      onChange={event => {
                        setBankSearch(event.target.value);
                        setBankCode("");
                        setAccountName("");
                        setVerifyError(null);
                      }} />
                  </label>
                )}
                <label htmlFor="bank" className="field-label">
                  Bank
                </label>
                <select
                  id="bank"
                  value={bankCode}
                  disabled={verifyingAccount || loading}
                  onChange={(event) => {
                    setBankCode(event.target.value);
                    setAccountName("");
                    setVerifyError(null);
                  }}
                  className="field"
                >
                  <option value="">{bankSearch && !matchingBanks.length ? "No matching banks" : "Choose a bank"}</option>
                  {matchingBanks.map((bank) => (
                    <option key={bank.code} value={bank.code}>
                      {bank.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="account-number" className="field-label">
                  Account number
                </label>
                <div className="flex gap-2">
                  <input
                    id="account-number"
                    type="text"
                    inputMode="numeric"
                    placeholder="10 digits"
                    value={accountNumber}
                    disabled={verifyingAccount || loading}
                    onChange={(event) => {
                      setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10));
                      setAccountName("");
                      setVerifyError(null);
                    }}
                    maxLength={10}
                    className="field"
                  />
                  <button
                    type="button"
                    onClick={verifyAccount}
                    disabled={verifyingAccount || loading || !bankCode || accountNumber.length !== 10}
                    className="btn shrink-0 border border-line bg-white !px-3.5 !py-2.5 !text-[0.8125rem] sm:!text-[0.8125rem] text-ink hover:border-lav-200 disabled:opacity-50"
                  >
                    {verifyingAccount ? "Verifying…" : "Verify"}
                  </button>
                </div>
              </div>

              {accountName && (
                <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-meta font-medium text-emerald-800">
                   {accountName}
                </p>
              )}

              {!accountName && verifyError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-meta leading-relaxed text-rose-700">
                  {verifyError}
                </p>
              )}

              {!accountName && !verifyError && (
                <p className="text-meta leading-relaxed text-ink-3">
                  Saving unlocks once the account is verified. The name shown comes from the bank,
                  not from anything you type, so a payout can only go to the account it was resolved
                  against.
                </p>
              )}

              {/* Stated up front rather than discovered as an error: this is the
                  rule the withdrawal API enforces, and a customer adding somebody
                  else's account should find out before they have filled in a
                  withdrawal and been refused. */}
              <p className="flex gap-2 rounded-xl border border-lav-200 bg-lav-50 px-3 py-2.5 text-meta leading-relaxed text-ink-2">

                <span>
                  Withdrawals are paid only to a bank account in the same name as the one that
                  funded your wallet. Money is never sent to a third-party account, so an account
                  in somebody else&apos;s name cannot be used — but you can still save it, and if the
                  names look different we will say so here rather than after you have filled in a
                  withdrawal. Support can review a name that is spelled differently by the bank.
                </span>
              </p>

              <button
                type="button"
                onClick={addBankAccount}
                disabled={loading || !bankCode || !accountNumber || !accountName}
                className="btn btn-primary w-full !py-2.5 !text-[0.8125rem] disabled:opacity-50"
              >
                {loading ? (
                  <>
                     Saving…
                  </>
                ) : (
                  <>
                     Save bank account
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="card p-4 sm:p-5">
            <p className="text-[0.9375rem] font-semibold">Saved accounts</p>
            {!loaded ? (
              <p className="mt-3 text-[0.8125rem] text-ink-3">Loading…</p>
            ) : bankAccounts.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-line bg-cream/50 px-4 py-5 text-center text-[0.8125rem] text-ink-3">
                Nothing saved yet. Add one and it can be used for every payout.
              </p>
            ) : (
              <div className="mt-3 grid gap-2">
                {bankAccounts.map((account) => (
                  <div
                    key={account.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-line bg-white px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink">
                        {account.bankName}
                        {account.isDefault && (
                          <span className="rounded-full bg-lav-50 px-2 py-0.5 text-micro font-semibold text-lav-700">
                            Default
                          </span>
                        )}
                      </p>
                      <p className="[overflow-wrap:anywhere] text-meta text-ink-2">{account.accountNumber}</p>
                      <p className="[overflow-wrap:anywhere] text-meta text-ink-3">{account.accountName}</p>
                      {account.payoutWarning && (
                        <p className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-micro leading-relaxed text-amber-900">

                          <span>{account.payoutWarning}</span>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteBankAccount(account.id)}
                      aria-label={`Remove ${account.bankName} account`}
                      className="min-h-11 shrink-0 rounded-lg px-3 py-2 text-meta font-semibold text-ink-2 transition-colors hover:bg-rose-50 hover:text-rose-600"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {review && <WithdrawalReviewDialog review={review} onSubmit={requestWithdrawal} onClose={() => setReview(null)} testMode={testMode} />}
    </section>
  );
}
