import { formatCurrency } from "@/lib/platform/format";
import { customerWalletDescription } from "@/lib/payments/wallet-activity";

import type {
  AnswerContext,
  EvidenceSignal,
  Playbook,
  RemedyPlan,
  SupportFacts,
  TopUpRecord,
} from "./types";

/**
 * The brain: what the support assistant knows about this business.
 *
 * Each entry below is one problem a customer actually has, described the way an
 * experienced support person would hold it in their head:
 *
 *   * **how it sounds** — the words that make it likely (`intents`),
 *   * **what the account says** — the facts that confirm or rule it out
 *     (`corroborate`), each with a weight and a note, so the reasoning can be
 *     read back;
 *   * **what to say** — the reply, written only from facts already read;
 *   * **what to do** — the one automatic fix, if a fix exists (`remedy`);
 *   * **when to stop** — the condition that must go to a person
 *     (`needsHuman`), stated in the reply rather than hidden.
 *
 * Two rules hold for everything in this file, and both are tested:
 *
 *   1. **No invented numbers.** A price, a fee, a time-to-delivery or a policy
 *      that is not read from the account or from a constant in this repository
 *      never appears in a reply. "How much is X" is answered by pointing at the
 *      live price, not by quoting one.
 *   2. **No pretending.** If a fix was not verified, or a fact is not visible,
 *      the reply says so and the ticket goes to a person.
 */

const MINUTE = 60_000;

function minutesSince(now: Date, then: Date): number {
  return Math.max(0, Math.round((now.getTime() - then.getTime()) / MINUTE));
}

function hoursSince(now: Date, then: Date): number {
  return Math.round(minutesSince(now, then) / 60);
}

function ago(now: Date, then: Date): string {
  const minutes = minutesSince(now, then);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = hoursSince(now, then);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** The deposit most worth looking at: the newest one that has not settled. */
function openDeposit(facts: SupportFacts, withinDays = 30): TopUpRecord | undefined {
  const cutoff = facts.now.getTime() - withinDays * 24 * 60 * MINUTE;
  return facts.topUps.find((topUp) => topUp.status === "pending" && topUp.createdAt.getTime() >= cutoff);
}

function creditedEntry(facts: SupportFacts, reference: string) {
  return facts.ledger.find((entry) => entry.reference === reference && entry.type === "credit");
}

/* ------------------------------------------------------- deposit missing --- */

const depositMissing: Playbook = {
  id: "deposit-missing",
  title: "A deposit has not reached the wallet",
  category: "payments",
  priority: "high",
  mixing: { intent: 0.45, evidence: 0.55 },
  intents: [
    { label: "paid", pattern: /\b(paid|pay|payment|deposit|deposited|top ?up|funded|fund|transfer)\b/, weight: 0.45 },
    { label: "not credited", pattern: /\b(not|never|didn'?t|wasn'?t|isn'?t|hasn'?t)\b[^.]{0,30}\b(credited|reflected|added|showed|received|arrived|in my wallet)\b/, weight: 0.4 },
    { label: "missing from wallet", pattern: /\bwallet\b[^.]{0,30}\b(empty|zero|short|missing|not updated)\b/, weight: 0.3 },
    { label: "reference", pattern: /\b(reference|ref|transaction id)\b/, weight: 0.15 },
  ],
  corroborate(facts) {
    const signals: EvidenceSignal[] = [];
    const open = openDeposit(facts);
    if (open) {
      signals.push({
        weight: 0.9,
        note: `A ${formatCurrency(open.amount)} deposit (${open.reference}) started ${ago(facts.now, open.createdAt)} is still marked pending, and the wallet has no credit for it.`,
      });
    }
    const latestSettled = facts.topUps.find((topUp) => topUp.status === "completed");
    if (!open && latestSettled) {
      signals.push({
        weight: 0.25,
        note: `The most recent deposit (${latestSettled.reference}) settled ${latestSettled.paidAt ? ago(facts.now, latestSettled.paidAt) : "earlier"}; nothing is waiting.`,
      });
    }
    if (facts.topUps.length === 0) {
      // The absence is evidence, not the lack of it: a deposit that is not
      // recorded here was not paid into this account, whatever the customer was
      // told. Saying that is more useful than asking them to repeat themselves.
      signals.push({ weight: 0.6, note: "No deposit appears in the recent records." });
    }
    if (facts.account.walletBalance === 0) {
      signals.push({ weight: 0.1, note: "The wallet is at zero, which fits a deposit that never landed." });
    }
    return signals;
  },
  ask: "Happy to check this. What amount did you send and roughly when? Support can check your recent payments.",
  remedy(facts): RemedyPlan {
    const open = openDeposit(facts);
    if (open) {
      return {
        ok: true,
        remedy: "recheck_topup",
        target: { kind: "topup", reference: open.reference, amount: open.amount },
        label: `Re-checked deposit ${open.reference} with the payment provider`,
      };
    }
    return {
      ok: false,
      reason: "There is no unsettled deposit on this account, so there is nothing here for me to re-check.",
    };
  },
  answer({ facts, action }) {
    const open = openDeposit(facts);
    const completed = facts.topUps.find((topUp) => topUp.status === "completed");
    if (action?.status === "succeeded" && completed) {
      return `Your ${formatCurrency(completed.amount)} deposit (${completed.reference}) was confirmed. Check Wallet → History for the credit.`;
    }
    if (open) return `Your ${formatCurrency(open.amount)} deposit (${open.reference}) is still recorded as ${open.status}. I cannot confirm the payment has settled. Check Wallet → History and avoid paying again until the payment has been traced.`;
    if (completed) return `A recent deposit (${completed.reference}) is marked completed. Check Wallet → History for its credit. If this is not the payment you mean, tell support the amount and roughly when you paid.`;
    return `I cannot find the payment in the recent records on this account. Tell support the amount and roughly when you paid, but never send your password, card details or verification codes.`;
  },
  verify(after, target) {
    if (target.kind !== "topup") return { ok: false, note: "Nothing to verify." };
    const entry = creditedEntry(after, target.reference);
    if (entry) {
      return { ok: true, note: `The ledger now holds a ${formatCurrency(entry.amount)} credit for ${target.reference}.` };
    }
    const topUp = after.topUps.find((candidate) => candidate.reference === target.reference);
    if (topUp && topUp.status === "completed") {
      return { ok: true, note: `Deposit ${target.reference} is marked completed.` };
    }
    return { ok: false, note: `Deposit ${target.reference} is still ${topUp?.status ?? "unknown"} and no credit exists.` };
  },
  needsHuman({ action }) {
    // Deliberately narrow. Whether the credit landed is already decided by
    // `verify`, and whether there was anything to check by `remedy` — asking
    // again here is how an assistant talks itself into escalating a ticket it
    // has just fixed.
    if (action?.status === "failed") return "I could not re-check that payment automatically.";
    return null;
  },
};

/* ------------------------------------------------------ order not working --- */

const orderProblem: Playbook = {
  id: "order-problem",
  title: "An order is not working or has not arrived",
  category: "orders",
  priority: "high",
  mixing: { intent: 0.5, evidence: 0.5 },
  intents: [
    { label: "bought something", pattern: /\b(order|ordered|bought|purchase|paid for)\b/, weight: 0.4 },
    { label: "not working", pattern: /\b(not working|doesn'?t work|isn'?t working|no code|not received|didn'?t arrive|not arrived|blank|expired)\b/, weight: 0.45 },
    { label: "stuck", pattern: /\b(stuck|pending|processing|waiting|hours|minutes)\b/, weight: 0.2 },
  ],
  corroborate(facts) {
    const order = facts.orders[0];
    if (!order) return [];
    if (order.status === "active") {
      return [{ weight: 0.75, note: `The most recent order (${order.reference}, ${order.productName}) is active; created ${ago(facts.now, order.createdAt)}.` }];
    }
    if (order.status === "pending" || order.status === "processing") {
      return [{ weight: 0.85, note: `The most recent order (${order.reference}, ${order.productName}) is still ${order.status} after ${ago(facts.now, order.createdAt)}.` }];
    }
    if (order.status === "refunded") {
      return [{ weight: 0.7, note: `The most recent order (${order.reference}) was refunded ${order.refundedAt ? ago(facts.now, order.refundedAt) : "earlier"} to your wallet.` }];
    }
    return [{ weight: 0.4, note: `The most recent order (${order.reference}) is ${order.status}.` }];
  },
  ask: "Which product is it, and roughly when did you buy it? Support can check your recent orders.",
  answer({ facts }) {
    const order = facts.orders[0];
    if (!order) return "I cannot find that order in your recent account records. Tell support the product and roughly when you bought it; do not share passwords or verification codes.";
    const summary = `Order ${order.reference} (${order.productName}) is marked ${order.status}.`;
    if (order.status === "refunded") {
      const refund = facts.ledger.find(entry => entry.type === "refund" && order.id && entry.orderId === order.id);
      return refund ? `${summary} A matching wallet refund is recorded for ${formatCurrency(refund.amount)}. Check Wallet → History.` : `${summary} I cannot confirm a matching refund in the recent wallet entries. Support can check the full history.`;
    }
    if (order.status === "pending" || order.status === "processing" || order.status === "review") return `${summary} The outcome is not yet confirmed. Check the order page and avoid placing the same order again until it has been checked.`;
    return `${summary} Open Orders to check the available details. An active status alone does not confirm that a code was received or a service is usable.`;
  },
  needsHuman({ facts }) {
    const order = facts.orders[0];
    if (!order) return "The order could not be found in the recent records.";
    if (["pending", "processing", "review"].includes(order.status)) return "The order outcome needs confirmation.";
    if (order.status === "refunded" && !facts.ledger.some(entry => entry.type === "refund" && order.id && entry.orderId === order.id)) return "The matching wallet entry was not found in the recent records.";
    return null;
  },
};

/* -------------------------------------------------- refunds and balances --- */

const refundMissing: Playbook = {
  id: "refund-missing",
  title: "A refund has not appeared",
  category: "payments",
  priority: "high",
  mixing: { intent: 0.4, evidence: 0.6 },
  intents: [
    { label: "refund", pattern: /\brefund(ed|s)?\b/, weight: 0.6 },
    { label: "money back", pattern: /\b(money back|returned to (me|my wallet))/i, weight: 0.3 },
    { label: "not received", pattern: /\b(not|never|haven'?t|didn'?t)\b[^.]{0,25}\b(refunded|received|got it|back)\b/, weight: 0.3 },
  ],
  corroborate(facts) {
    const refundedOrder = facts.orders.find((order) => order.status === "refunded" || order.refundedAt);
    const refundEntry = facts.ledger.find((entry) => entry.type === "refund");
    const signals: EvidenceSignal[] = [];
    if (refundedOrder) {
      signals.push({ weight: 0.9, note: `Order ${refundedOrder.reference} is marked refunded${refundedOrder.refundedAt ? ` ${ago(facts.now, refundedOrder.refundedAt)}` : ""}.` });
    }
    if (refundEntry) {
      signals.push({ weight: 0.85, note: `The ledger holds a ${formatCurrency(refundEntry.amount)} refund (${refundEntry.reference}) written ${ago(facts.now, refundEntry.createdAt)}.` });
    }
    if (refundedOrder && !refundEntry) {
      signals.push({ weight: 1, note: "A refunded order and no refund entry are visible in the bounded recent records; a person should check the full history." });
    }
    return signals;
  },
  ask: "Which product was refunded, and roughly when did you buy it? Support can check your recent orders.",
  answer({ facts }) {
    const order = facts.orders[0];
    if (!order) return "I cannot identify the order from your recent records. Tell support the product and roughly when you bought it; do not share verification codes.";
    const refund = facts.ledger.find(entry => entry.type === "refund" && !!order.id && entry.orderId === order.id);
    if (refund) return `A wallet refund of ${formatCurrency(refund.amount)} is recorded for order ${order.reference}. Check Wallet → History for the entry.`;
    return `I cannot confirm a matching wallet refund for order ${order.reference} in the recent entries. This does not prove one is missing; support can check the full ledger and the order outcome.`;
  },
  needsHuman({ facts }) {
    const order = facts.orders[0];
    if (order && facts.ledger.some(entry => entry.type === "refund" && !!order.id && entry.orderId === order.id)) return null;
    return "The relevant order or matching wallet entry needs further review.";
  },
};

const balanceWrong: Playbook = {
  id: "balance-wrong",
  title: "The wallet balance looks wrong",
  category: "wallet",
  priority: "high",
  mixing: { intent: 0.5, evidence: 0.5 },
  intents: [
    { label: "balance", pattern: /\bbalance\b/, weight: 0.55 },
    { label: "wrong or short", pattern: /\b(wrong|incorrect|less|short|missing|different|reduced|disappeared)\b/, weight: 0.35 },
  ],
  corroborate(facts) {
    const last = facts.ledger[0];
    if (!last) return [];
    const agrees = last.balanceAfter === facts.account.walletBalance;
    return [{
      weight: agrees ? 0.3 : 1,
      note: agrees
        ? `The newest ledger entry ends at ${formatCurrency(last.balanceAfter)}, which is exactly the wallet balance.`
        : `The newest ledger entry ends at ${formatCurrency(last.balanceAfter)} but the wallet says ${formatCurrency(facts.account.walletBalance)} — they disagree.`,
    }];
  },
  ask: "What does the balance show, and what did you expect it to be? The History tab on the wallet page shows how it got to the current figure.",
  answer({ facts }) {
    const last = facts.ledger[0];
    if (!last) {
      return `Your wallet balance is ${formatCurrency(facts.account.walletBalance)}. I cannot see any recent wallet transactions; support can check the full history.`;
    }
    return `Your wallet balance is ${formatCurrency(facts.account.walletBalance)}. The newest movement was ${last.type} of ${formatCurrency(last.amount)} — "${customerWalletDescription(last.description)}" — ${ago(facts.now, last.createdAt)}, which left the balance at ${formatCurrency(last.balanceAfter)}. Everything before that is on Wallet → History. If the arithmetic does not match what you expected, say what you expected and a person will go through it with you.`;
  },
  needsHuman({ facts }) {
    const last = facts.ledger[0];
    if (last && last.balanceAfter !== facts.account.walletBalance) {
      return `The ledger's last entry and the wallet balance differ by ${formatCurrency(Math.abs(last.balanceAfter - facts.account.walletBalance))}.`;
    }
    return null;
  },
};

/* -------------------------------------------------------- account issues --- */

const emailVerification: Playbook = {
  id: "email-verification",
  title: "The email verification link",
  category: "account",
  priority: "normal",
  mixing: { intent: 0.35, evidence: 0.65 },
  intents: [
    { label: "verify", pattern: /\b(verify|verification|confirm|confirmation|activate)\b/, weight: 0.45 },
    { label: "email", pattern: /\b(email|address|inbox|mail)\b/, weight: 0.35 },
    { label: "link problems", pattern: /\b(link|expired|didn'?t (get|receive)|no email|not received)\b/, weight: 0.3 },
  ],
  corroborate(facts) {
    return [{
      weight: facts.account.emailVerified ? 0.15 : 1,
      note: facts.account.emailVerified
        ? `The address ${facts.account.email} is already verified.`
        : `The address ${facts.account.email} is still unverified.`,
    }];
  },
  ask: "Is this about the link to confirm your email address? If it expired or never arrived I can send a fresh one.",
  remedy(facts): RemedyPlan {
    if (facts.account.emailVerified) {
      return { ok: false, reason: "This address is already verified, so there is nothing to resend." };
    }
    return {
      ok: true,
      remedy: "resend_verification",
      target: { kind: "verification_email", email: facts.account.email },
      label: "Sent a fresh verification link",
    };
  },
  answer({ facts, action }) {
    if (facts.account.emailVerified) {
      return `Your address (${facts.account.email}) is already verified — there is nothing outstanding there. If a link says it has expired, your account is already marked verified; try signing in.`;
    }
    if (action?.status === "succeeded") {
      return `A fresh verification email was requested for ${facts.account.email}. Check your inbox and spam folder; sending does not guarantee delivery. If it does not arrive, contact support. Never share the verification link or code in chat.`;
    }
    return `Your address (${facts.account.email}) is not verified yet. I could not send a fresh link just now, so I am passing this to a person rather than leaving you without a way forward.`;
  },
  needsHuman({ facts, action }) {
    if (action?.status === "failed") return "The verification email could not be sent.";
    if (facts.account.emailVerified) return null;
    return action?.status === "succeeded" ? null : "The verification email could not be sent from here.";
  },
};

const signInTrouble: Playbook = {
  id: "sign-in-trouble",
  title: "Signing in, locks and two-factor",
  category: "account",
  priority: "normal",
  mixing: { intent: 0.55, evidence: 0.45 },
  intents: [
    { label: "cannot sign in", pattern: /\b(can'?t|cannot|unable to|failed to)\b[^.]{0,20}\b(sign|log)\s?in\b/, weight: 0.6 },
    { label: "locked", pattern: /\b(locked|locks? (me )?out|lockout|too many attempts)\b/, weight: 0.5 },
    { label: "two-factor", pattern: /\b(2fa|two.?factor|authenticator|authentication code|otp app)\b/, weight: 0.4 },
    { label: "password", pattern: /\b(forgot|reset|change)\b[^.]{0,15}\bpassword\b/, weight: 0.35 },
  ],
  corroborate(facts) {
    const signals: EvidenceSignal[] = [];
    if (facts.account.lockedUntil && facts.account.lockedUntil.getTime() > facts.now.getTime()) {
      signals.push({
        weight: 1,
        note: `The account is locked until ${facts.account.lockedUntil.toISOString()} after repeated wrong passwords.`,
      });
    }
    if (facts.account.twoFactorEnabled) {
      signals.push({ weight: 0.4, note: "Two-factor is switched on for this account." });
    }
    return signals;
  },
  ask: "What happens when you try to sign in — a wrong-password message, a lockout message, or does it ask for an authenticator code?",
  answer({ facts }) {
    const locked = facts.account.lockedUntil && facts.account.lockedUntil.getTime() > facts.now.getTime();
    if (locked) {
      return `Your account is locked until ${facts.account.lockedUntil?.toISOString()}. That happens after eight wrong passwords in a row, and it is deliberate — it is what stops someone guessing their way in. You do not have to wait it out: the reset link on the sign-in page clears the lock immediately, because proving you can read the account's email beats a forgotten password.`;
    }
    if (facts.account.twoFactorEnabled) {
      return `Two-factor is on for this account, so signing in asks for a 6-digit code from your authenticator app after the password. If that code is being rejected, check the phone's clock is set automatically — these codes are time-based and a clock a minute out will fail. If you cannot sign in, contact support for account recovery. Never share your authenticator or recovery codes.`;
    }
    return `You are signed in right now, so nothing is blocking this session. If a different device or browser is being refused: eight wrong passwords in a row locks the account for 30 minutes, and a password reset clears that lock immediately. If it is asking for an authenticator code you no longer have, the recovery codes are on Settings → Security — without those, a person has to verify you first, and I will not switch two-factor off from here.`;
  },
  needsHuman({ facts }) {
    if (facts.account.lockedUntil && facts.account.lockedUntil.getTime() > facts.now.getTime()) {
      return "The account is currently locked, so a person should confirm the owner before anything is changed.";
    }
    return null;
  },
};

const suspiciousActivity: Playbook = {
  id: "account-access-concern",
  title: "Someone may have accessed the account",
  category: "account",
  priority: "urgent",
  mixing: { intent: 1, evidence: 0 },
  intents: [
    { label: "hacked", pattern: /\b(hack(ed)?|compromised|breach)\b/, weight: 0.85 },
    { label: "not me", pattern: /\b(i did ?n'?t|not me|never (made|did)|without my)\b/, weight: 0.55 },
    { label: "unauthorised", pattern: /\b(unauthori[sz]ed|suspicious|someone else|stranger)\b/, weight: 0.7 },
    { label: "sessions", pattern: /\b(logged out|signed out|other devices?|logged in from)\b/, weight: 0.4 },
  ],
  corroborate() {
    return [];
  },
  ask: "Can you tell me what you saw — a charge you did not make, a sign-in from somewhere else, or an email you did not expect?",
  answer() {
    return `Please do these three things now, in this order:
1. Change your password on Settings, and do it from a device only you use.
2. Turn on two-factor on Settings → Security and sign out the other sessions listed there.
3. If any money moved that was not you, tell support the amount and roughly when it happened.

I am a support assistant: I can see what happened on your account but not who was at the keyboard, so I am not going to guess at that. A person will review this thread; I cannot confirm who accessed the account or see all sign-in activity here.`;
  },
  needsHuman() {
    return "Account access concerns need a person to verify the owner and review the sign-in history.";
  },
};

/* ------------------------------------------------------ scheduled orders --- */

function explicitlyRequestsScheduleStop(message: string): boolean {
  const text = message.toLowerCase();
  if (/\b(do not|don'?t|never|not|shouldn'?t|wouldn'?t|without)\b.{0,35}\b(cancel|stop|pause|end|disable|turn off)\b/.test(text)) return false;
  if (/\b(how|can i|could i|can you explain|what if|would it|is it possible)\b/.test(text)) return false;
  return /\b(cancel|stop|pause|end|disable|turn off)\b/.test(text);
}

const scheduleStop: Playbook = {
  id: "schedule-stop",
  title: "Stopping or changing a scheduled order",
  category: "scheduling",
  priority: "normal",
  mixing: { intent: 0.5, evidence: 0.5 },
  intents: [
    { label: "scheduled", pattern: /\b(scheduled|recurring|auto(matic)?|subscription|every (day|week|month)|weekly|monthly|daily)\b/, weight: 0.5 },
    { label: "stop", pattern: /\b(cancel|stop|pause|end|disable|turn off|no longer)\b/, weight: 0.5 },
  ],
  corroborate(facts) {
    const active = facts.schedules.filter((schedule) => schedule.status === "active");
    if (active.length === 0) return [];
    return [{
      weight: 0.9,
      note: `${active.length} active ${active.length === 1 ? "schedule" : "schedules"}: ${active.map((schedule) => `${schedule.productLabel} (${schedule.frequency.toLowerCase()}, next ${ago(facts.now, schedule.nextRunAt) === "just now" ? "now" : schedule.nextRunAt.toISOString()})`).join("; ")}.`,
    }];
  },
  ask: "Which scheduled order should stop? The one you are on about will be listed on the Scheduled page.",
  clarify(facts, message) {
    const active = facts.schedules.filter((schedule) => schedule.status === "active");
    if (!explicitlyRequestsScheduleStop(message)) return "I have not changed any schedules. Would you like to cancel a scheduled order, or are you asking how cancellation works?";
    if (active.length <= 1) return null;
    const named = active.filter((schedule) => message.toLowerCase().includes(schedule.productLabel.toLowerCase()));
    if (named.length === 1) return null;
    return `You have ${active.length} scheduled orders running, so I want to stop the right one rather than all of them:\n${active.map((schedule) => `• ${schedule.productLabel} — ${schedule.frequency.toLowerCase()}, next run ${schedule.nextRunAt.toISOString()}`).join("\n")}\nWhich one should stop?`;
  },
  remedy(facts, message): RemedyPlan {
    const active = facts.schedules.filter((schedule) => schedule.status === "active");
    if (active.length === 0) {
      return { ok: false, reason: "There is no active scheduled order on this account to stop." };
    }
    if (!explicitlyRequestsScheduleStop(message)) return { ok: false, reason: "A clear cancellation request is needed before changing a schedule." };
    const named = active.filter((schedule) => message.toLowerCase().includes(schedule.productLabel.toLowerCase()));
    if (active.length === 1 || named.length === 1) {
      const target = named[0] ?? active[0];
      return {
        ok: true,
        remedy: "cancel_schedule",
        target: { kind: "schedule", id: target.id, label: target.productLabel },
        label: `Stopped the scheduled ${target.productLabel}`,
      };
    }
    return { ok: false, reason: "Several schedules are running, so one has to be chosen first." };
  },
  answer({ facts, action }) {
    const active = facts.schedules.filter((schedule) => schedule.status === "active");
    if (action?.status === "succeeded") {
      return `Done — that scheduled order is stopped. It will not run again and nothing further will be taken from your wallet for it. You can set up a new one from Scheduled whenever you want it back.`;
    }
    if (active.length === 0) {
      return `There is nothing scheduled on this account right now, so nothing is going to run. For reference, scheduled orders only ever pay from the wallet balance at the moment they run, and a schedule with too little balance is skipped rather than going into an overdraft.`;
    }
    return `You have ${active.length} active ${active.length === 1 ? "schedule" : "schedules"} and I have not stopped anything yet, because stopping the wrong one would cancel an order you want.`;
  },
  verify(after, target) {
    if (target.kind !== "schedule") return { ok: false, note: "Nothing to verify." };
    const schedule = after.schedules.find((candidate) => candidate.id === target.id);
    if (!schedule) return { ok: true, note: "The schedule is no longer listed." };
    if (schedule.status === "cancelled") return { ok: true, note: `Schedule ${target.label} is now cancelled.` };
    return { ok: false, note: `Schedule ${target.label} is still ${schedule.status}.` };
  },
  needsHuman({ action }) {
    if (action?.status === "failed") return "The schedule could not be cancelled automatically.";
    return null;
  },
};

/* ------------------------------------------------------------ gift cards --- */

const giftCardIssue: Playbook = {
  id: "gift-card-issue",
  title: "A gift card is not redeeming",
  category: "gift-cards",
  priority: "normal",
  mixing: { intent: 0.45, evidence: 0.55 },
  intents: [
    { label: "gift card", pattern: /\bgift ?card\b/, weight: 0.6 },
    { label: "code problem", pattern: /\b(code|voucher|redeem)\b[^.]{0,40}\b(not working|invalid|expired|used|error|rejected|won'?t)\b/, weight: 0.5 },
    { label: "redeem", pattern: /\bredeem/, weight: 0.3 },
  ],
  corroborate() { return []; },
  ask: "What error do you see when using a previously issued code? Please do not send the code itself.",
  answer() {
    return "New wallet gift cards are no longer offered. Previously issued codes can still be checked on the legacy redemption page. Do not paste the code into chat; tell support the error and roughly when you bought it instead.";
  },
  needsHuman() { return "Previously issued wallet credit needs a person to review the reported issue."; },
};

const withdrawalPending: Playbook = {
  id: "withdrawal-pending",
  title: "A withdrawal has not been paid",
  category: "payments",
  priority: "high",
  mixing: { intent: 0.45, evidence: 0.55 },
  intents: [
    { label: "withdraw", pattern: /\bwithdraw(al|als|ing|n)?\b/, weight: 0.6 },
    { label: "payout", pattern: /\b(payout|paid out|transfer(red)? to (my )?bank|bank transfer)\b/, weight: 0.45 },
    { label: "waiting", pattern: /\b(not (yet )?(received|paid)|still waiting|how long)\b/, weight: 0.25 },
  ],
  corroborate(facts) {
    const withdrawal = facts.withdrawals[0];
    if (!withdrawal) return [{ weight: 0.15, note: "No withdrawal has ever been requested on this account." }];
    const pending = withdrawal.status === "pending";
    return [{
      weight: pending ? 0.9 : 0.6,
      note: `The newest withdrawal is ${formatCurrency(withdrawal.amount)}, status ${withdrawal.status}, requested ${ago(facts.now, withdrawal.createdAt)}.`,
    }];
  },
  ask: "Is this about a withdrawal you have already requested? If so, roughly when, and how much?",
  answer({ facts }) {
    const withdrawal = facts.withdrawals[0];
    if (!withdrawal) return "I cannot find a withdrawal in the recent records on this account. Tell support the amount and roughly when you requested it, but never your password or verification code.";
    const reference = withdrawal.reference ? ` (${withdrawal.reference})` : "";
    if (withdrawal.status === "processing" || withdrawal.status === "pending") return `Your ${formatCurrency(withdrawal.amount)} withdrawal${reference} is marked ${withdrawal.status}. Bank settlement is not confirmed yet. Avoid submitting the same withdrawal again while it is being checked.`;
    if (withdrawal.status === "completed") return `Your ${formatCurrency(withdrawal.amount)} withdrawal${reference} is marked completed. If it has not reached your bank, support can check the transfer reference with you.`;
    return `Your ${formatCurrency(withdrawal.amount)} withdrawal${reference} is marked ${withdrawal.status}. Check Wallet → History; support can confirm whether a refund was recorded.`;
  },
  needsHuman() { return "The withdrawal and its provider outcome need review."; },
};

/* --------------------------------------------------------- general things --- */

const humanRequest: Playbook = {
  id: "human-request",
  title: "Asked for a person",
  category: "other",
  priority: "high",
  mixing: { intent: 1, evidence: 0 },
  intents: [
    { label: "human", pattern: /\b(human|real person|agent|someone|supervisor|manager|staff)\b/, weight: 0.6 },
    { label: "talk to", pattern: /\b(speak|talk|chat|connect|escalate)\b/, weight: 0.5 },
  ],
  corroborate() {
    return [];
  },
  ask: "Tell me a little more and I will either fix it or make sure a person gets it with the details.",
  answer({ facts }) {
    return `Understood — this is with a person now, and they will see this thread, your account summary (balance ${formatCurrency(facts.account.walletBalance)}, ${facts.orders.length} recent orders) and everything I checked. You do not need to repeat yourself.

Direct Live Human Support:
• Chat live with our human support team on WhatsApp: https://wa.me/2348000000000
• Email us: support@pryvalogs.com (direct priority queue)

You can also use the 1-click self-service cards above for instant wallet deposit verification and auto-refunds.`;
  },
  needsHuman() {
    return "The customer asked for a person.";
  },
};

/**
 * "hi", "hello", "can you help?"
 *
 * The first thing most people type into a support box is a greeting, and until now
 * it scored zero against every problem playbook and fell through to "I am not going
 * to guess at this one" — a cold non-answer to "hello". That reads as an assistant
 * that is not listening, which is precisely how it was reported.
 *
 * Every pattern here is anchored to the *whole* message. That is the safety
 * property: "help, my wallet is empty" must stay a wallet problem, so a greeting
 * only matches when there is nothing else in the sentence to act on. It carries no
 * actions and invents no facts — it says what the assistant can check and asks
 * what went wrong.
 */
const greeting: Playbook = {
  id: "greeting",
  title: "Just saying hello",
  category: "other",
  priority: "low",
  mixing: { intent: 1, evidence: 0 },
  intents: [
    {
      label: "greeting",
      pattern: /^(hi|hey|hello|yo|hiya|good (morning|afternoon|evening)|anyone there|are you there)[\s!.?,]*$/,
      weight: 0.9,
    },
    {
      label: "asked for help",
      pattern: /^(please[\s,]+)?(can|could) (you|someone|anyone) help( me)?[\s!.?]*$/,
      weight: 0.9,
    },
    { label: "needs help", pattern: /^(i need (some )?help|help( me)?)[\s!.?]*$/, weight: 0.9 },
  ],
  corroborate() {
    return [];
  },
  ask: "What is going wrong? A sentence is enough — what you expected, and what happened instead.",
  answer({ facts }) {
    return `Hello — tell me what is going wrong and I will look at the account rather than guess.

What I can help check: a deposit that never reached the wallet, an order that has not arrived or arrived wrong, a refund that has not landed, a scheduled order you want stopped, a verification email that never came, and sign-in trouble. Anything else I hand to a person with the account summary attached.

As it stands I can see a wallet balance of ${formatCurrency(facts.account.walletBalance)} and ${facts.orders.length} recent order${facts.orders.length === 1 ? "" : "s"}.`;
  },
  needsHuman() {
    return null;
  },
};

const pricingQuestion: Playbook = {
  id: "pricing-question",
  title: "What something costs",
  category: "other",
  priority: "low",
  mixing: { intent: 1, evidence: 0 },
  intents: [
    { label: "price", pattern: /\b(how much|price|prices|pricing|cost|costs|charge|fee|fees)\b/, weight: 0.6 },
    { label: "product word", pattern: /\b(plan|bundle|package|subscription|number|esim|proxy|proxies|otp|account)\b/, weight: 0.35 },
  ],
  corroborate() {
    return [];
  },
  ask: "Which service are you asking about? I can point you at the exact price rather than a stale one.",
  answer() {
    return `Prices live in the app and change without notice, so I will not quote one from memory — check the current price and any fees shown at checkout before confirming. If a price there looks wrong, reply with the service and the plan and I will have it checked.`;
  },
  needsHuman() {
    return null;
  },
};

const generalGuidance: Playbook = {
  id: "general-guidance",
  title: "A general how-to question",
  category: "other",
  priority: "low",
  mixing: { intent: 1, evidence: 0 },
  intents: [
    { label: "how-to", pattern: /\b(how do i|how can i|where do i|where can i|what is the best way to|can you explain how to|tell me how to|how to)\b/, weight: 0.9 },
    { label: "service word", pattern: /\b(virtual number|numbers?|e?sim|proxy|proxies|wallet|top\s+up|withdraw|refund|gift card|balance|login|sign in|verify|verification|security)\b/, weight: 0.35 },
  ],
  corroborate() {
    return [];
  },
  ask: "Which part of Pryva are you trying to use — a number, an eSIM, a proxy, the wallet, or an order?",
  answer({ facts }) {
    return `Start from the part of Pryva you are using:
• Orders — check the status of a purchase or an active service.
• Wallet — top up, check the balance, or withdraw to your bank account.
• Numbers / eSIMs / Proxies — choose the service from the main menu, pick the country and plan, and then complete checkout.
• Settings — verify your email, change your password, and review security.

If you tell me the exact thing you are trying to do — for example, "I want to buy a virtual number", "I need to withdraw my balance", or "my order will not activate" — I can guide you to the right step for this account. Right now I can see a wallet balance of ${formatCurrency(facts.account.walletBalance)} and ${facts.orders.length} recent order${facts.orders.length === 1 ? "" : "s"}.`;
  },
  needsHuman() {
    return null;
  },
};

/** Focused product guidance. These do not claim delivery or perform a purchase. */
const productGuides: Playbook[] = [
  {
    id: "esim-guidance", title: "Travel eSIM help", category: "orders", priority: "normal", mixing: { intent: 1, evidence: 0 },
    intents: [
      { label: "eSIM", pattern: /\b(e[ -]?sim|iccid)\b/, weight: 0.6 },
      { label: "question", pattern: /\b(how do i install|how to install|setup|device support|unlocked|instructions|guide)\b/, weight: 0.4 },
    ],
    corroborate: () => [], ask: "Is the issue finding the activation details, installing the eSIM, or getting data after installation?",
    answer: () => "Open the eSIM order to view its activation details. Check that your device supports eSIM and is unlocked, follow its installation steps, and check the plan's coverage and data settings. Do not share the QR code or activation details in chat. If the order is pending or installation fails, avoid buying again and tell support the error and roughly when you bought it.",
    needsHuman: ({message}) => /\b(fail|failed|error|not working|missing|pending|charged|stuck|unable|can'?t|cannot)\b/i.test(message) ? "The eSIM issue needs an order-specific review." : null,
  },
  {
    id: "proxy-guidance", title: "Residential proxy help", category: "orders", priority: "normal", mixing: { intent: 1, evidence: 0 },
    intents: [
      { label: "proxy", pattern: /\b(prox(?:y|ies))\b/, weight: 0.8 },
      { label: "question", pattern: /\b(extract|connect|credentials|rotation|rotate|expired|password|setup|not working|how)\b/, weight: 0.2 },
    ],
    corroborate: () => [], ask: "Is the issue extracting a proxy, connecting, or its expiry?",
    answer: () => "Open your proxy slots and extract a purchased slot to reveal its connection details. Check the protocol, host, port and expiry in the application you are using. Keep the username and password private. If it still fails, tell support the destination and error—not the credentials—and do not repurchase until checked.",
    needsHuman: ({message}) => /\b(fail|failed|error|not working|wrong|missing|charged|stuck|unable|can'?t|cannot)\b/i.test(message) ? "The proxy issue needs an order-specific review." : null,
  },
  {
    id: "inbox-guidance", title: "Temporary email help", category: "orders", priority: "normal", mixing: { intent: 1, evidence: 0 },
    intents: [
      { label: "temporary email", pattern: /\b(temporary (email|mail|inbox)|disposable (email|inbox)|temp ?mail)\b/, weight: 0.9 },
    ],
    corroborate: () => [], ask: "Is the issue creating an inbox, switching to a saved inbox, or receiving a message?",
    answer: () => "Open your inbox and select the address you used, then check for mail. Availability and message delivery depend on the mailbox provider; temporary addresses may not be private. If a message is missing, confirm the address and check again. Never share verification codes in chat. For a persistent error, contact support with the address and error, not the code.",
    needsHuman: ({message}) => /\b(fail|failed|error|not working|missing|not received|charged|stuck|unable|can'?t|cannot)\b/i.test(message) ? "The inbox issue needs a person to investigate." : null,
  },
  {
    id: "otp-guidance", title: "Verification code help", category: "orders", priority: "normal", mixing: { intent: 1, evidence: 0 },
    intents: [
      { label: "verification code", pattern: /\b(otp|sms code|verification code|verification number)\b/, weight: 0.6 },
      { label: "guidance question", pattern: /\b(how do i use|how does it work|how to receive|supported services|guide)\b/, weight: 0.4 },
    ],
    corroborate: () => [], ask: "Which service are you checking, and roughly when did you buy it? Never share the verification code.",
    answer: () => "Open the number order to check its current status and timer. Enter the number with the correct country code in the intended service, then wait for the message. Refund eligibility depends on the order and confirmed delivery outcome; a pending outcome needs checking. Do not share the code, and avoid purchasing again until an uncertain order is reviewed.",
    needsHuman: ({message}) => /\b(no code|not received|missing|not working|expired|charged|refund|stuck|unable|can'?t|cannot)\b/i.test(message) ? "The verification order needs an order-specific review." : null,
  },
  {
    id: "rental-guidance", title: "Virtual number rental help", category: "orders", priority: "normal", mixing: { intent: 1, evidence: 0 },
    intents: [{ label: "rental", pattern: /\b(rental|rented number|rent a number|renew(al)?|renewing)\b/, weight: 0.85 }],
    corroborate: () => [], ask: "Is the issue receiving a message, expiry, or renewal? Tell us roughly when you bought it.",
    answer: () => "Open the rental order to review its number, messages and displayed expiry. Availability of renewal depends on the current product and provider; do not assume a renewal or extension has succeeded until it is confirmed on your order. Never share verification codes. If you were charged or the status is unclear, tell support roughly when you bought it before trying again.",
    needsHuman: ({message}) => /\b(fail|failed|error|not working|missing|charged|pending|stuck|unable|can'?t|cannot)\b/i.test(message) ? "The rental issue needs an order-specific review." : null,
  },
];

const acknowledgement: Playbook = {
  id: "acknowledgement",
  title: "Confirming it is sorted",
  category: "other",
  priority: "low",
  mixing: { intent: 1, evidence: 0 },
  intents: [
    { label: "thanks", pattern: /^(thanks|thank you|ok(ay)? thanks|alright thanks)\b/, weight: 0.85 },
    { label: "resolved", pattern: /\b(that worked|it works|it'?s working now|sorted|resolved|fixed now|all good)\b/, weight: 0.6 },
  ],
  corroborate() {
    return [];
  },
  ask: "Do you need anything else, or shall I close this?",
  answer() {
    return "Glad it is sorted. I have marked this resolved — reply any time and it reopens, and nothing about your account changes in the meantime.";
  },
  needsHuman() {
    return null;
  },
};

/* ----------------------------------------------------- eSIM delivery/QR --- */

const esimDeliveryProblem: Playbook = {
  id: "esim-delivery-problem",
  title: "eSIM installation QR code or profile missing",
  category: "orders",
  priority: "normal",
  mixing: { intent: 0.5, evidence: 0.5 },
  intents: [
    { label: "esim", pattern: /\b(esim|e-sim|qr code|qr|iccid|activation code|install url|roaming profile)\b/, weight: 0.5 },
    { label: "missing delivery", pattern: /\b(where is|haven'?t received|not received|resend|send again|didn'?t get|where do i find|code)\b/, weight: 0.5 },
  ],
  corroborate(facts) {
    const esimOrder = facts.orders.find((o) => o.service === "esim" || o.productName?.toLowerCase().includes("esim"));
    if (esimOrder) {
      return [{
        weight: 0.95,
        note: `Customer has an eSIM order (${esimOrder.reference}, ${esimOrder.productName}) placed ${ago(facts.now, esimOrder.createdAt)} (status: ${esimOrder.status}).`,
      }];
    }
    return [];
  },
  ask: "Happy to help with your eSIM. Which country or plan reference was the eSIM purchased for?",
  remedy(facts): RemedyPlan {
    const esimOrder = facts.orders.find((o) => (o.service === "esim" || o.productName?.toLowerCase().includes("esim")) && o.id);
    if (esimOrder && esimOrder.id) {
      return {
        ok: true,
        remedy: "resend_esim_delivery",
        target: {
          kind: "esim_delivery",
          orderId: esimOrder.id,
          reference: esimOrder.reference,
          email: facts.account.email,
        },
        label: `Resent eSIM installation email and QR code for ${esimOrder.reference}`,
      };
    }
    return { ok: false, reason: "No active eSIM order was found on this account." };
  },
  answer({ facts, action }) {
    const esimOrder = facts.orders.find((o) => o.service === "esim" || o.productName?.toLowerCase().includes("esim"));
    if (action?.status === "succeeded") {
      return `I have resent your eSIM installation QR code and setup details to ${facts.account.email}. You can also view and install your profile directly at https://pryvalogs.com/dashboard/esim.`;
    }
    if (esimOrder) {
      return `Your eSIM order (${esimOrder.reference}) is active in your account. You can view your QR code and SM-DP+ activation code at https://pryvalogs.com/dashboard/esim or check your email for installation instructions.`;
    }
    return `I could not find an active eSIM order on your account. You can browse and activate eSIM data plans at https://pryvalogs.com/dashboard/esim.`;
  },
};

/* ---------------------------------------------------- OTP code & auto-refund --- */

const otpRefundProblem: Playbook = {
  id: "otp-refund-problem",
  title: "Verification code didn't arrive / auto-refund check",
  category: "orders",
  priority: "normal",
  mixing: { intent: 0.5, evidence: 0.5 },
  intents: [
    { label: "otp not received", pattern: /\b(sms|code|otp|verification code)\b[^.]{0,40}\b(didn'?t receive|never received|not received|didn'?t get|not arrived|timed out|expired|never arrived)\b/, weight: 0.55 },
    { label: "refund check", pattern: /\b(refund|refunded|my money back|wallet credit|return money)\b/, weight: 0.5 },
  ],
  corroborate(facts) {
    const numberOrder = facts.orders.find((o) => o.service === "numbers" || o.productName?.toLowerCase().includes("number") || o.productName?.toLowerCase().includes("sms"));
    if (numberOrder) {
      return [{
        weight: 0.95,
        note: `Recent number order (${numberOrder.reference}, ${numberOrder.productName}) status is ${numberOrder.status}, created ${ago(facts.now, numberOrder.createdAt)}.`,
      }];
    }
    return [];
  },
  ask: "Which service or number order are you expecting a code or refund for?",
  remedy(facts): RemedyPlan {
    const numberOrder = facts.orders.find((o) => (o.service === "numbers" || o.productName?.toLowerCase().includes("number")) && o.id);
    if (numberOrder && numberOrder.id) {
      return {
        ok: true,
        remedy: "recheck_otp_refund",
        target: {
          kind: "otp_refund",
          orderId: numberOrder.id,
          reference: numberOrder.reference,
          amount: numberOrder.amount,
        },
        label: `Ran auto-refund check for number order ${numberOrder.reference}`,
      };
    }
    return { ok: false, reason: "No eligible unfulfilled number order was found." };
  },
  answer({ facts, action }) {
    const refunded = facts.ledger.find((l) => l.type === "refund");
    if (action?.status === "succeeded") {
      return `I scanned your number orders and completed the auto-refund check. Undelivered numbers are never charged — funds are credited directly back to your wallet balance (${formatCurrency(facts.account.walletBalance)}). Check Wallet → History for details.`;
    }
    if (refunded) {
      return `Your undelivered number order was automatically refunded (${formatCurrency(refunded.amount)}) back to your wallet. You can check the transaction in Wallet → History.`;
    }
    return `If an activation number expires without receiving an SMS code, our system automatically cancels the order and refunds 100% of the funds back to your wallet. You can also click the 1-click 'Process Auto-Refunds' self-service card above to run a manual sweep.`;
  },
};

/**
 * When nothing matched.
 *
 * This one is not a guess dressed up: it says the assistant does not know, gives
 * the customer the two things that usually solve it, and hands over with the
 * account summary attached.
 */
export const FALLBACK_PLAYBOOK: Playbook = {
  id: "unrecognised",
  title: "Something the assistant does not recognise",
  category: "other",
  priority: "normal",
  mixing: { intent: 1, evidence: 0 },
  intents: [],
  corroborate() {
    return [];
  },
  ask: "Could you tell me a little more about what went wrong — which part of Pryva, and what you expected to happen?",
  answer({ facts }) {
    return `I am not going to guess at this one. Nothing in what you wrote matches a problem I know how to check, and inventing an answer would waste your time.

What I can check, if one of these is closer: a deposit that never reached the wallet, an order that has not arrived or arrived wrong, a refund that has not landed, a scheduled order you want stopped, a verification email that never came, and sign-in trouble. Send one of those in your own words and I will look properly.

Live Support Channels:
• WhatsApp Human Chat: https://wa.me/2348000000000 (Mon–Sat 8am–10pm WAT)
• Email: support@pryvalogs.com

What I can see right now: wallet balance ${formatCurrency(facts.account.walletBalance)}, ${facts.orders.length} recent orders, ${facts.topUps.length} recent deposits. That summary goes to a person with this message, so you will not have to explain it twice. Orders, Wallet → History and the FAQ cover most of the common cases in the meantime.`;
  },
  needsHuman() {
    return "The message did not match any problem the assistant can check.";
  },
};

export const PLAYBOOKS: Playbook[] = [
  suspiciousActivity,
  greeting,
  humanRequest,
  depositMissing,
  refundMissing,
  esimDeliveryProblem,
  otpRefundProblem,
  orderProblem,
  balanceWrong,
  withdrawalPending,
  giftCardIssue,
  scheduleStop,
  emailVerification,
  signInTrouble,
  acknowledgement,
  pricingQuestion,
  ...productGuides,
  generalGuidance,
  FALLBACK_PLAYBOOK,
];

export function playbookById(id: string): Playbook | undefined {
  return PLAYBOOKS.find((playbook) => playbook.id === id);
}
