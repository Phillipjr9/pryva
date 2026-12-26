import { sql } from "drizzle-orm";

import type { OrderServiceTag } from "@/lib/services/registry";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  key: varchar("key", { length: 64 }).primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
}, (table) => [index("rate_limit_buckets_reset_at_idx").on(table.resetAt)]);

export const catalogSnapshots = pgTable("catalog_snapshots", {
  key: varchar("key", { length: 128 }).primaryKey(),
  // NULL until the first complete supplier walk is atomically published.
  payload: jsonb("payload"),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }),
  leaseOwner: uuid("lease_owner"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
}, (table) => [index("catalog_snapshots_lease_idx").on(table.leaseExpiresAt)]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 200 }).notNull().unique(),
  // Google identities are bound by their stable verified subject, never by email alone.
  googleSubject: varchar("google_subject", { length: 255 }).unique(),
  passwordHash: text("password_hash").notNull(),
  walletBalance: integer("wallet_balance").notNull().default(0),
  /**
   * Money already committed to in-flight purchases (`wallet_reservations`).
   *
   * Moved out of `wallet_balance` by a reserve and back by a release or a
   * settle, inside one UPDATE, so the two figures can never disagree within a
   * committed transaction. It exists because "balance was enough" read before a
   * supplier call is not a reservation: two concurrent orders both read the same
   * balance and both spend. Available funds are `wallet_balance` — reserved
   * money is no longer available, and no route may spend it twice.
   */
  walletReserved: integer("wallet_reserved").notNull().default(0),
  // NULL until the owner proves control of the address. Privilege that is granted
  // by matching this row's email (ADMIN_EMAILS) must not treat an unverified
  // address as the owner's: signup accepted any string.
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  // Consecutive wrong passwords. Reset on success, on lock, and on reset.
  // The lock is an instant rather than a flag so it expires without a job.
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /**
   * When the customer closed the account.
   *
   * Set instead of deleting the row, because orders, ledger rows, withdrawals,
   * gift cards and payment records cascade from here and those records have to
   * outlive the account (chargebacks, refunds, supplier disputes, fraud review).
   * Every auth path reads this: a row with a timestamp can never be signed into,
   * whatever else survived. See `migrations/0024_account_deletions.sql`.
   */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  /** Reversible operator suspension; distinct from account closure. */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  /**
   * Salted one-way fingerprint of the address the account used.
   *
   * The email itself is replaced with an unreachable tombstone, so without this a
   * person writing in months later about a payout could not be matched to their
   * retained records. Same construction as the fraud signals; the salt is what
   * keeps it un-reversible.
   */
  deletedEmailHash: varchar("deleted_email_hash", { length: 64 }),
}, (table) => [
  index("users_deleted_idx").on(table.deletedAt),
  // Migration 0044: the signup-spike count and newest-first console listings.
  index("users_created_idx").on(table.createdAt),
]);

/**
 * The receipt for a closed account.
 *
 * Not a copy of anything — counts of what was kept, when, why, and the network the
 * request came from (hashed). The rows themselves stay where they always were, so
 * a dispute can still be answered with the real order and the real ledger.
 */
/**
 * Every delivery the payment webhook received, including the ones it refused.
 *
 * Written best-effort after the money decision has already been made, so a logging
 * failure can never turn a settled payout into a retry. It holds an event name, a
 * reference, a verdict and a timestamp — never a payload, never bank details —
 * which is what an operator needs to answer "is the webhook arriving, and is it
 * doing anything?" without reading a log stream.
 *
 * Pruned to 30 days by the nightly job.
 */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    event: varchar("event", { length: 60 }).notNull(),
    reference: varchar("reference", { length: 60 }),
    signatureValid: boolean("signature_valid").notNull(),
    outcome: varchar("outcome", { length: 40 }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("webhook_events_received_idx").on(table.receivedAt),
    index("webhook_events_event_idx").on(table.event),
  ],
);

/**
 * What Resend reported happened to a message after we handed it over.
 *
 * Mirrors `webhookEvents` on the payment side. See
 * `migrations/0031_email_delivery_events.sql` for why "sent" is not "delivered".
 */
export const emailDeliveryEvents = pgTable(
  "email_delivery_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerEventId: varchar("provider_event_id", { length: 100 }),
    event: varchar("event", { length: 60 }).notNull(),
    messageId: varchar("message_id", { length: 100 }),
    recipientDomain: varchar("recipient_domain", { length: 200 }),
    signatureValid: boolean("signature_valid").notNull(),
    outcome: varchar("outcome", { length: 40 }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_delivery_events_provider_event_idx").on(table.providerEventId),
    index("email_delivery_events_received_idx").on(table.receivedAt),
    index("email_delivery_events_message_idx").on(table.messageId),
  ],
);

/**
 * The two emails a new account receives exactly once: the verification receipt
 * and the welcome.
 *
 * The unique `(user_id, kind)` index is the duplicate guard, not the code around
 * it. Both sends hang off `users.email_verified_at` becoming non-null, and two
 * callers can reach that state at the same moment -- the token confirm route and
 * the resend route's "already verified" branch. A race can therefore cost a
 * duplicate insert attempt, never a duplicate email in somebody's inbox.
 *
 * See `migrations/0032_welcome_verified_emails.sql`.
 */
export const onboardingEmailLog = pgTable(
  "onboarding_email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** `verified` (the receipt) or `welcome` (the introduction). */
    kind: varchar("kind", { length: 24 }).notNull(),
    /** `pending`, `accepted`, `refused`, `skipped`, or `review`. */
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    providerMessageId: varchar("provider_message_id", { length: 100 }),
    detail: varchar("detail", { length: 200 }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("onboarding_email_log_user_kind_idx").on(table.userId, table.kind),
    index("onboarding_email_log_created_idx").on(table.createdAt),
  ],
);

/**
 * An operator-requested account closure awaiting email confirmation.
 *
 * The operator starts the ban; a confirmation link is mailed to the account's
 * address, and the closure only takes effect when that link is clicked. The
 * identity scrubbing and record retention follow the same rules as
 * self-service closure (see `users.deleted_at` and `account_deletions`).
 */
export const adminBans = pgTable("admin_bans", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  adminId: uuid("admin_id")
    .notNull()
    .references(() => users.id, { onDelete: "set null" }),
  adminEmail: varchar("admin_email", { length: 200 }).notNull(),
  reason: varchar("reason", { length: 200 }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accountDeletions = pgTable(
  "account_deletions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
    reason: varchar("reason", { length: 40 }).notNull().default("self_service"),
    retained: jsonb("retained").notNull().default({}),
    /**
     * What the customer gave up by closing with money in the wallet.
     *
     * Written down rather than discarded, because "I had ₦4,500 in there" is a
     * question somebody will ask, and the ledger carries the same figure as a
     * debit so the balance arithmetic still holds on a closed account.
     */
    forfeited: integer("forfeited").notNull().default(0),
    ipHash: varchar("ip_hash", { length: 64 }),
  },
  (table) => [
    index("account_deletions_user_idx").on(table.userId),
    index("account_deletions_deleted_idx").on(table.deletedAt),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: varchar("token", { length: 128 }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sessions_user_idx").on(table.userId)],
);

/**
 * Single-use password reset tokens.
 *
 * Only a SHA-256 hash of the token is stored: anyone who reads this table must
 * not be able to reset a password with what they find. A token is valid until it
 * is used or expires, and requesting a new one supersedes any outstanding token
 * for that account so only the most recent link works.
 */
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("password_reset_tokens_hash_idx").on(table.tokenHash),
    index("password_reset_tokens_user_idx").on(table.userId),
  ],
);

/**
 * A pending change of the account's email address.
 *
 * The token is proven against the *new* address before anything moves — proving
 * the old one would let a stolen session redirect every future password reset.
 * Only the hash is stored, and one request may be live per account so a second
 * attempt replaces the first link rather than leaving two valid.
 */
export const emailChangeRequests = pgTable(
  "email_change_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    newEmail: varchar("new_email", { length: 320 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("email_change_requests_user_idx").on(table.userId)],
);

export const emailVerificationTokens = pgTable(
  "email_verification_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_verification_tokens_hash_idx").on(table.tokenHash),
    index("email_verification_tokens_user_idx").on(table.userId),
  ],
);

export const bulkBatches = pgTable("bulk_batches", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  requestId: uuid("request_id").notNull(),
  intentHash: varchar("intent_hash", { length: 64 }).notNull(),
  total: integer("total").notNull(),
  unitCount: integer("unit_count").notNull(),
  status: varchar("status", { length: 24 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("bulk_batches_user_request_idx").on(table.userId, table.requestId)]);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: varchar("reference", { length: 32 }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    service: varchar("service", { length: 40 }).$type<OrderServiceTag>().notNull(),
    productSlug: varchar("product_slug", { length: 80 }).notNull(),
    productName: varchar("product_name", { length: 160 }).notNull(),
    planLabel: varchar("plan_label", { length: 120 }).notNull(),
    region: varchar("region", { length: 80 }).notNull(),
    duration: varchar("duration", { length: 80 }).notNull(),
    amount: integer("amount").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    /**
     * Which provider fulfilled this order, and therefore which one has to be
     * asked to release the unit on a refund.
     *
     * No default, deliberately. A default of "simulated" -- demo language left
     * over in a production column -- meant any insert path that forgot to name a
     * provider silently recorded a supplier that does not exist, and
     * cancelUpstream would then match nothing and quietly fail to release the
     * unit. A missing provider is now a database error instead of a plausible
     * looking wrong answer.
     */
    provider: varchar("provider", { length: 40 }).notNull(),
    providerRequestId: varchar("provider_request_id", { length: 160 }),
    referenceCode: text("reference_code"),
    otpCode: varchar("otp_code", { length: 12 }),
    /** Immutable proof the provider confirmed the code actually arrived. */
    codeReceivedAt: timestamp("code_received_at", { withTimezone: true }),
    /** JSON array of delivered credential strings (marketplace accounts only). */
    accounts: text("accounts"),
    /**
     * eSIM only: the profile's ICCID, its `LPA:` activation credential and the
     * supplier's one-tap install link.
     *
     * The activation code is a bearer credential — anyone holding it installs
     * the plan — so it is only ever read back onto the owner's order page, never
     * listed in an order index, never logged and never emailed. The ICCID is the
     * durable half: the supplier documents a lost credential as recoverable by
     * re-reading the profile, and that read is addressed by ICCID.
     */
    esimIccid: varchar("esim_iccid", { length: 40 }),
    esimActivationCode: text("esim_activation_code"),
    esimInstallUrl: text("esim_install_url"),
    /**
     * Boosting orders only: the profile/post the customer asked us to grow, and
     * how many units they bought. Null on every other service. The link is kept
     * because it is what was ordered and the only way to settle a delivery
     * dispute after the fact.
     */
    targetLink: varchar("target_link", { length: 500 }),
    quantity: integer("quantity"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    refundCheckedAt: timestamp("refund_checked_at", { withTimezone: true }),
    requestIntent: varchar("request_intent", { length: 160 }),
    /**
     * Set when a refund committed but the provider unit could not be released:
     * the money is back with the customer and the number may still be working,
     * so an owner has to finish it by hand.
     */
    reconciliationNote: text("reconciliation_note"),
    /**
     * What this unit actually cost us, in naira.
     *
     * The provider's charged amount where it reports one, otherwise the price it
     * quoted before we bought. Persisted because the cost sheet is a planning
     * document, not a source of truth: real margin per plan and per destination
     * can only be measured from what suppliers actually charged. Never shown to
     * customers -- it is wholesale cost. For eSIM this is a pre-purchase
     * estimate, not a verified supplier charge or actual funding cost.
     */
    warrantyUntil: timestamp("warranty_until", { withTimezone: true }),
    supplierRefundObservedAt: timestamp("supplier_refund_observed_at", { withTimezone: true }),
    providerCostNgn: integer("provider_cost_ngn"),
    // Optional for legacy rows; every new purchase supplies a per-user key that
    // makes a retried request replay the original order instead of buying a
    // second number and debiting twice.
    requestId: uuid("request_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("orders_user_idx").on(table.userId),
    uniqueIndex("orders_user_request_idx").on(table.userId, table.requestId),
    // Migration 0044. Open orders are a sliver of this table; every sweep that
    // looks for them filters on status first, so the index leads with it.
    index("orders_status_created_idx").on(table.status, table.createdAt),
    index("orders_created_idx").on(table.createdAt),
  ],
);

/**
 * A durable hold on wallet funds, taken before any paid supplier call.
 *
 * The status vocabulary is the whole of `RESERVATION_STATUS` above: a `held` row
 * is money moved out of the spendable balance but not yet spent; `settled` and
 * `released` are the two clean endings; `review` is the honest one for an outcome
 * nobody can classify, and it stays there until a human decides.
 *
 * `(user_id, request_id)` is unique, mirroring the order idempotency key: a
 * retried purchase replays its hold instead of reserving the same price twice.
 * See `migrations/0047_wallet_reservations.sql`.
 */
export const walletReservations = pgTable(
  "wallet_reservations",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    service: varchar("service", { length: 40 }).$type<OrderServiceTag>().notNull(),
    amount: integer("amount").notNull(),
    status: varchar("status", { length: 24 }).$type<ReservationStatus>().notNull(),
    /** Offer/plan + price + terms, so a retry against a different basket is refused. */
    fingerprint: varchar("fingerprint", { length: 160 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("wallet_reservations_user_request_idx").on(table.userId, table.requestId),
    // The hot read is every open hold for one account. Partial, so settled and
    // released history does not have to be scanned to find them.
    index("wallet_reservations_open_idx").on(table.userId).where(sql`status IN ('held', 'review')`),
    index("wallet_reservations_expiry_idx").on(table.expiresAt).where(sql`status = 'held'`),
  ],
);

/** Provider-side proxy slots attached to a Pryva order; credentials are never persisted. */
export const proxySlots = pgTable("proxy_slots", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  providerSlotId: varchar("provider_slot_id", { length: 100 }).notNull().unique(),
  country: varchar("country", { length: 2 }).notNull(),
  state: varchar("state", { length: 100 }),
  proxyType: integer("proxy_type").notNull(),
  status: varchar("status", { length: 24 }).notNull().default("purchased"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("proxy_slots_order_idx").on(table.orderId)]);

/** Short-lived immutable retail quote; one quote can fund at most one order. */
export const foxreloadQuotes = pgTable("foxreload_quotes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  productId: varchar("product_id", { length: 64 }).notNull(),
  productName: varchar("product_name", { length: 160 }).notNull(),
  quantity: integer("quantity").notNull(),
  wholesaleTotal: varchar("wholesale_total", { length: 32 }).notNull(),
  /** Immutable buyer-visible terms of a consumed quote, if applicable. */
  customerTerms: varchar("customer_terms", { length: 500 }),
  currency: varchar("currency", { length: 3 }).notNull(),
  amount: integer("amount").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  orderId: uuid("order_id").references(() => orders.id),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  /** Durable one-at-a-time confirmation submission; never store the code. */
  clientCodeState: varchar("client_code_state", { length: 16 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("foxreload_quotes_expiry_idx").on(table.expiresAt)]);

/**
 * Which `wallet_transactions.type` values move the balance which way.
 *
 * The column is a free varchar and `amount` is always positive, so the type is
 * the only thing that gives a row its direction: a credit's amount is added to
 * the previous balance, a debit's is subtracted. A reader that hard-codes one
 * word for "money out" gets the arithmetic backwards for every row outside it —
 * which is how the nightly ledger check came to report every payout as a break,
 * because a withdrawal is written as `withdrawal`, not `debit`.
 */
export const WALLET_DEBIT_TYPES = ["debit", "withdrawal"] as const;
export const WALLET_CREDIT_TYPES = ["credit", "refund"] as const;

/**
 * Every status a wallet hold may hold.
 *
 * `held` is money that moved out of the spendable balance but has not been
 * spent. A path may only end its own hold: `settled` when the supplier delivered,
 * `released` when the supplier definitively did nothing, and `review` when the
 * answer is unknown. `review` never releases and never retries — releasing funds
 * for an order the supplier may have accepted is how a customer gets a free
 * product, and retrying is how we pay twice.
 */
export const RESERVATION_STATUS = {
  held: "held",
  settled: "settled",
  released: "released",
  review: "review",
} as const;

export type ReservationStatus = (typeof RESERVATION_STATUS)[keyof typeof RESERVATION_STATUS];

/** Every value the ledger's `type` column is allowed to hold. */
export type WalletEntryType = (typeof WALLET_DEBIT_TYPES)[number] | (typeof WALLET_CREDIT_TYPES)[number];

export const walletTransactions = pgTable(
  "wallet_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    type: varchar("type", { length: 24 }).notNull(),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    description: varchar("description", { length: 200 }).notNull(),
    reference: varchar("reference", { length: 40 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("wallet_user_idx").on(table.userId),
    // Migration 0044. Refund checks and order pages look the ledger up by order
    // alone; rows with no order (top-ups, payouts) are left out of the index.
    index("wallet_transactions_order_idx").on(table.orderId).where(sql`order_id IS NOT NULL`),
    index("wallet_transactions_created_idx").on(table.createdAt),
  ],
);

/**
 * The whole vocabulary `payment_topups.status` ever holds.
 *
 * A row is created `pending` by the top-up route and moved to `completed` by
 * `completeTopUp` — nothing else writes it. The word for "the money arrived" is
 * *not* `paid`: that belongs to the withdrawals table, where it describes a
 * payout leaving, not a deposit landing. Readers that invented their own word
 * silently counted nothing.
 */
export const TOPUP_STATUS = { pending: "pending", completed: "completed" } as const;

// A server-created top-up is required before a signed Paystack event can
// credit a wallet. The reference is unique, so retries are idempotent.
export const paymentTopups = pgTable(
  "payment_topups",
  {
    reportedFeeKobo: integer("reported_fee_kobo"),
    reference: varchar("reference", { length: 40 }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /**
     * The account holder's name at the moment this deposit settled, frozen
     * thereafter. Withdrawals may only be paid to a bank account whose resolved
     * name matches it — see src/lib/payments/withdrawal-name-check.ts.
     *
     * Deliberately not `users.name`, which the profile endpoint edits at any
     * time: a reference that can be changed after the money arrives cannot prove
     * who sent it. NULL for deposits that settled before migration 0012, and a
     * NULL fails the payout check closed rather than being treated as a match.
     */
    payerName: varchar("payer_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("payment_topups_user_idx").on(table.userId)],
);

// Inserted by PostgreSQL triggers alongside wallet ledger/status changes. The
// Resend worker claims rows with a lease; provider calls happen after commit.
/**
 * An administrator's reviewed payout name for one account.
 *
 * The depositor name frozen on the first deposit is never edited — it is the
 * evidence of what was recorded when the money arrived. An approval beside it
 * widens the set of bank-account names that may be paid, for one user, until it
 * is revoked. See src/lib/payments/withdrawal-name-check.ts.
 */
export const payoutNameApprovals = pgTable(
  "payout_name_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    approvedName: varchar("approved_name", { length: 200 }).notNull(),
    depositorName: varchar("depositor_name", { length: 200 }),
    reason: varchar("reason", { length: 500 }).notNull(),
    approvedByEmail: varchar("approved_by_email", { length: 320 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByEmail: varchar("revoked_by_email", { length: 320 }),
  },
  (table) => [
    index("payout_name_approvals_user_idx").on(table.userId),
    uniqueIndex("payout_name_approvals_live_idx").on(table.userId).where(sql`revoked_at IS NULL`),
  ],
);

export const walletEmailOutbox = pgTable("wallet_email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  walletTransactionId: uuid("wallet_transaction_id").references(() => walletTransactions.id, { onDelete: "cascade" }),
  withdrawalId: uuid("withdrawal_id").references(() => withdrawals.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
  // Snapshot, not a foreign key: deleting a bank must not erase its security alert.
  bankAccountId: uuid("bank_account_id"),
  // IDs only: neither support messages nor WebAuthn credential material is copied.
  supportTicketId: uuid("support_ticket_id"),
  supportMessageId: uuid("support_message_id"),
  passkeyRowId: uuid("passkey_row_id"),
  bankNameSnapshot: varchar("bank_name_snapshot", { length: 100 }),
  bankLastFour: varchar("bank_last_four", { length: 4 }),
  recipientName: varchar("recipient_name", { length: 120 }),
  reminderExpiry: timestamp("reminder_expiry", { withTimezone: true }),
  notificationDueAt: timestamp("notification_due_at", { withTimezone: true }),
  notificationLockedUntil: timestamp("notification_locked_until", { withTimezone: true }),
  eventKind: varchar("event_kind", { length: 40 }).notNull(),
  recipient: varchar("recipient", { length: 200 }).notNull(),
  payload: text("payload"),
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lockToken: uuid("lock_token"),
  firstAttemptAt: timestamp("first_attempt_at", { withTimezone: true }),
  providerMessageId: varchar("provider_message_id", { length: 100 }),
  lastError: varchar("last_error", { length: 80 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("wallet_email_outbox_transaction_idx").on(table.walletTransactionId).where(sql`event_kind = 'wallet'`),
  uniqueIndex("wallet_email_outbox_bank_link_idx").on(table.bankAccountId).where(sql`event_kind = 'bank_linked'`),
  uniqueIndex("wallet_email_outbox_support_reply_idx").on(table.supportMessageId).where(sql`event_kind = 'support_reply'`),
  uniqueIndex("wallet_email_outbox_passkey_event_idx").on(table.passkeyRowId, table.eventKind).where(sql`event_kind IN ('passkey_added', 'passkey_removed')`),
  uniqueIndex("wallet_email_outbox_purchase_recorded_idx").on(table.walletTransactionId).where(sql`event_kind = 'purchase_recorded'`),
  uniqueIndex("wallet_email_outbox_withdrawal_event_idx").on(table.withdrawalId, table.eventKind),
  uniqueIndex("wallet_email_outbox_order_event_idx").on(table.orderId, table.eventKind).where(sql`event_kind NOT IN ('number_code','expiry_3d','expiry_1d')`),
  uniqueIndex("wallet_email_expiry_idx").on(table.orderId, table.eventKind, table.reminderExpiry).where(sql`reminder_expiry IS NOT NULL`),
  index("wallet_email_outbox_user_idx").on(table.userId),
  index("wallet_email_outbox_due_idx").on(table.status, table.availableAt),
  index("wallet_email_outbox_notification_due_idx").on(table.status, table.notificationDueAt).where(sql`notification_due_at IS NOT NULL`),
]);

/** Once-per-account milestone; historical buyers are marked without sending mail. */
export const firstPurchaseEmailClaims = pgTable("first_purchase_email_claims", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 16 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 200 }).notNull(),
  topic: varchar("topic", { length: 80 }).notNull(),
  message: text("message").notNull(),
  status: varchar("status", { length: 24 }).notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const giftCards = pgTable(
  "gift_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 20 }).notNull().unique(),
    requestId: uuid("request_id"),
    amount: integer("amount").notNull(),
    initialAmount: integer("initial_amount").notNull(),
    purchasedBy: uuid("purchased_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redeemedBy: uuid("redeemed_by").references(() => users.id, { onDelete: "set null" }),
    recipientEmail: varchar("recipient_email", { length: 200 }),
    message: text("message"),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("gift_cards_code_idx").on(table.code),
    index("gift_cards_status_idx").on(table.status),
    index("gift_cards_purchased_by_idx").on(table.purchasedBy),
    index("gift_cards_redeemed_by_idx").on(table.redeemedBy),
  ],
);

export const scheduledOrders = pgTable(
  "scheduled_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    service: varchar("service", { length: 40 }).$type<OrderServiceTag>().notNull(),
    productSlug: varchar("product_slug", { length: 80 }).notNull(),
    frequency: varchar("frequency", { length: 24 }).notNull(),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastOrderId: uuid("last_order_id").references(() => orders.id, { onDelete: "set null" }),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("scheduled_orders_user_idx").on(table.userId),
    index("scheduled_orders_next_run_idx").on(table.nextRunAt),
    index("scheduled_orders_status_idx").on(table.status),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    message: text("message").notNull(),
    type: varchar("type", { length: 40 }).notNull().default("info"),
    targetId: uuid("target_id"),
    eventKey: varchar("event_key", { length: 120 }),
    read: integer("read").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("notifications_event_idx").on(table.userId, table.eventKey),
    index("notifications_user_idx").on(table.userId),
    index("notifications_read_idx").on(table.read),
  ],
);

export const securityViolations = pgTable(
  "security_violations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    userEmail: varchar("user_email", { length: 200 }),
    type: varchar("type", { length: 40 }).notNull(),
    details: text("details").notNull(),
    ip: varchar("ip", { length: 45 }),
    url: varchar("url", { length: 500 }),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("security_violations_user_idx").on(table.userId),
    index("security_violations_type_idx").on(table.type),
    index("security_violations_created_idx").on(table.createdAt),
  ],
);

export const withdrawals = pgTable(
  "withdrawals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    fee: integer("fee").notNull().default(0),
    bankName: varchar("bank_name", { length: 100 }).notNull(),
    accountNumber: varchar("account_number", { length: 20 }).notNull(),
    accountName: varchar("account_name", { length: 200 }).notNull(),
    recipientCode: varchar("recipient_code", { length: 100 }),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    reference: varchar("reference", { length: 50 }).notNull().unique(),
    // Optional for legacy rows; all new customer requests supply a per-user key.
    requestId: uuid("request_id"),
    // Snapshot of the selected bank-account id, retained even if it is removed.
    bankAccountId: uuid("bank_account_id"),
    // The provider reference is saved before initiation; transferReference is
    // Paystack's returned transfer code. Legacy processing rows remain NULL.
    paystackReference: varchar("paystack_reference", { length: 50 }),
    transferReference: varchar("transfer_reference", { length: 100 }),
    failureReason: text("failure_reason"),
    /**
     * Advisory fraud flag for the admin queue.
     *
     * `low` by default, so every existing row keeps its meaning and no payout
     * path changes behaviour because this column appeared. It is read by an
     * operator, never by an automated payment decision.
     */
    riskLevel: varchar("risk_level", { length: 16 }).notNull().default("low"),
    riskReasons: text("risk_reasons"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("withdrawals_user_idx").on(table.userId),
    index("withdrawals_status_idx").on(table.status),
    index("withdrawals_reference_idx").on(table.reference),
    uniqueIndex("withdrawals_user_request_idx").on(table.userId, table.requestId),
    uniqueIndex("withdrawals_paystack_reference_idx").on(table.paystackReference),
  ],
);

export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bankName: varchar("bank_name", { length: 100 }).notNull(),
    bankCode: varchar("bank_code", { length: 20 }).notNull(),
    accountNumber: varchar("account_number", { length: 20 }).notNull(),
    accountName: varchar("account_name", { length: 200 }).notNull(),
    recipientCode: varchar("recipient_code", { length: 100 }),
    isDefault: integer("is_default").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("bank_accounts_user_idx").on(table.userId),
  ],
);

/**
 * A disposable inbox.
 *
 * The free tier is the one thing Pryva gives away, and it is built to be
 * outgrown: one inbox a day, read while it is alive, nothing retained. The paid
 * tier sells volume and history rather than time, because the supplier sets an
 * inbox's own lifetime and sells no duration -- which is what made four
 * duration-based tiers undeliverable when they were tried.
 *
 * Two limits are partial unique indexes rather than application checks, because
 * both are decided by two requests arriving at once and buying an inbox spends
 * real money the moment it is created. See migration 0013.
 */
export const disposableInboxes = pgTable(
  "disposable_inboxes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Which source supplied it, so a stranded inbox can still be cancelled. */
    provider: varchar("provider", { length: 32 }).notNull(),
    /** The provider's own handle; polling and cancelling both need it. */
    providerInboxId: varchar("provider_inbox_id", { length: 191 }).notNull(),
    address: varchar("address", { length: 320 }).notNull(),
    domain: varchar("domain", { length: 255 }),
    /** `free` | `paid`. Decides which limits apply and whether messages are kept. */
    tier: varchar("tier", { length: 16 }).notNull().default("free"),
    /**
     * The order that paid for a paid inbox. Free inboxes move no money and leave
     * this NULL: recording them as orders would put zero-revenue rows into margin
     * analytics and would need an order status that means "nothing was sold".
     */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    /** `active` | `discarded` | `expired` | `failed` */
    status: varchar("status", { length: 24 }).notNull().default("active"),
    /**
     * `<userId>:<yyyy-mm-dd>` for free inboxes, NULL for paid ones. The unique
     * index on it is what makes "one free inbox per day" survive two concurrent
     * requests, and scoping it by NULL keeps it from colliding across tiers.
     */
    dailyKey: varchar("daily_key", { length: 80 }),
    /**
     * The provider's own expiry, when it reports one. We may end an inbox sooner;
     * nothing can make one live longer than the supplier allows.
     */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Scoped to the free tier on purpose: a paid bundle is several concurrent
    // inboxes, so a blanket one-active-inbox index would make it unsellable.
    uniqueIndex("disposable_inboxes_one_active_free_per_user")
      .on(table.userId)
      .where(sql`${table.status} = 'active' AND ${table.tier} = 'free'`),
    uniqueIndex("disposable_inboxes_free_daily_key")
      .on(table.dailyKey)
      .where(sql`${table.dailyKey} IS NOT NULL`),
    index("disposable_inboxes_user_idx").on(table.userId),
  ],
);

/**
 * A message that arrived in an inbox.
 *
 * Retained for paid inboxes -- that retention is the product. Polling re-reads
 * the whole mailbox and the provider gives its messages no identity, so
 * `fingerprint` hashes the parts that do distinguish one from another and the
 * unique index makes a repeated poll insert nothing. Without it every refresh
 * would duplicate the mailbox.
 */
export const inboxMessages = pgTable(
  "inbox_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inboxId: uuid("inbox_id")
      .notNull()
      .references(() => disposableInboxes.id, { onDelete: "cascade" }),
    /** Denormalised so a customer's messages can be listed and deleted with them. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fingerprint: varchar("fingerprint", { length: 64 }).notNull(),
    subject: text("subject"),
    fromAddress: text("from_address"),
    body: text("body"),
    /** The parsed verification code, when the provider recognised one. */
    code: varchar("code", { length: 64 }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("inbox_messages_once_per_inbox").on(table.inboxId, table.fingerprint),
    index("inbox_messages_inbox_idx").on(table.inboxId),
    index("inbox_messages_user_idx").on(table.userId),
  ],
);

export type User = typeof users.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type WalletTransaction = typeof walletTransactions.$inferSelect;
export type ContactMessage = typeof contactMessages.$inferSelect;
/**
 * A review of an order that was actually delivered.
 *
 * `orderId` is unique in the migration, so one purchase yields at most one
 * review. `service` and `productName` are copied from the order rather than
 * joined, so delisting a product cannot silently detach or rewrite a published
 * review. Nothing is public until `status` becomes 'published'.
 */
export const productReviews = pgTable(
  "product_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    service: varchar("service", { length: 40 }).$type<OrderServiceTag>().notNull(),
    productName: varchar("product_name", { length: 160 }).notNull(),
    rating: integer("rating").notNull(),
    headline: varchar("headline", { length: 80 }),
    body: text("body").notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    moderatorNote: text("moderator_note"),
    moderatedBy: uuid("moderated_by").references(() => users.id, { onDelete: "set null" }),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("product_reviews_order_id_key").on(table.orderId),
    index("product_reviews_status_created_idx").on(table.status, table.createdAt),
    index("product_reviews_user_idx").on(table.userId),
  ],
);

export type GiftCard = typeof giftCards.$inferSelect;
export type ScheduledOrder = typeof scheduledOrders.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type SecurityViolation = typeof securityViolations.$inferSelect;
export type Withdrawal = typeof withdrawals.$inferSelect;
export type BankAccount = typeof bankAccounts.$inferSelect;
export type DisposableInbox = typeof disposableInboxes.$inferSelect;
export type InboxMessage = typeof inboxMessages.$inferSelect;
export type ProductReview = typeof productReviews.$inferSelect;

/**
 * Who did what in the admin console, and to whom.
 *
 * Every privileged mutation that moves money or changes an account writes one
 * row here. It is deliberately append-only: nothing in the app updates or
 * deletes an entry, and there is no route that exposes one to a customer.
 *
 * `actor_email` is snapshotted rather than joined. An email is the identity a
 * human recognises in a dispute, and the account it came from may be renamed or
 * removed later; the ledger has to keep saying what was true when the action ran.
 *
 * The entry is a *record*, not the source of truth: the wallet ledger remains
 * authoritative for money. A failed insert is logged loudly and does not roll
 * back an action that already moved funds -- see `src/lib/admin/admin-audit.ts` for why
 * that trade was chosen and what it costs.
 */
/**
 * One row per business day: the nightly close, and the evidence that it ran.
 *
 * `status` starts at 'running' and is updated when the sweep finishes, so a
 * crashed run leaves a visible row instead of no trace. `totals` is a report
 * (jsonb) — nothing joins to it; the money stays in the tables that constrain it.
 */
export const reconciliationRuns = pgTable(
  "reconciliation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    day: date("day").notNull().unique(),
    status: varchar("status", { length: 16 }).notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    accountsChecked: integer("accounts_checked").notNull().default(0),
    discrepancies: integer("discrepancies").notNull().default(0),
    totals: jsonb("totals"),
    notes: text("notes"),
  },
  (table) => [index("reconciliation_runs_started_idx").on(table.startedAt)],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** NULL only if the acting account is later deleted (deletion is not offered yet). */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    actorEmail: varchar("actor_email", { length: 200 }).notNull(),
    /** Dotted verbs such as `withdrawal.approve`, so filters stay stable. */
    action: varchar("action", { length: 64 }).notNull(),
    /** `order` | `withdrawal` | `user` | `message` | `gift_card`. */
    targetType: varchar("target_type", { length: 32 }).notNull(),
    /** An id or reference. Not a foreign key: targets live in several tables. */
    targetId: varchar("target_id", { length: 191 }).notNull(),
    /** Human-readable, already redacted. Never credentials, codes or full account numbers. */
    summary: text("summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("admin_audit_log_created_idx").on(table.createdAt),
    index("admin_audit_log_actor_idx").on(table.actorId),
    index("admin_audit_log_target_idx").on(table.targetType, table.targetId),
  ],
);

export type AdminAuditEntry = typeof adminAuditLog.$inferSelect;

/**
 * A user's TOTP enrolment. `enabledAt` NULL means an enrolment was started and
 * abandoned; sign-in only demands a code once it is set.
 *
 * The secret is encrypted here, never stored as issued: a database dump must not
 * hand over the second factor. See `src/lib/identity/two-factor.ts`.
 */
export const userTwoFactor = pgTable("user_two_factor", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secretCiphertext: text("secret_ciphertext").notNull(),
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
  /**
   * The last TOTP time-step accepted, so a code cannot be replayed within its
   * own validity window. BIGINT because a step is seconds since the epoch / 30.
   */
  lastUsedStep: bigint("last_used_step", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One-way hashes of the ten single-use recovery codes. Plaintext is shown once. */
export const twoFactorRecoveryCodes = pgTable(
  "two_factor_recovery_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("two_factor_recovery_codes_hash_idx").on(table.userId, table.codeHash),
    index("two_factor_recovery_codes_user_idx").on(table.userId),
  ],
);

/** Short-lived sign-in challenge. Only the SHA-256 of the token is stored. */
export const twoFactorChallenges = pgTable(
  "two_factor_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("two_factor_challenges_user_idx").on(table.userId),
    index("two_factor_challenges_expires_idx").on(table.expiresAt),
  ],
);

/**
 * A support conversation, not a support form submission.
 *
 * `contact_messages` is the public form: anonymous, one-way, no thread. A
 * customer with a problem needs the other shape — a thread they can add to, that
 * can be answered by the assistant or by a person, and whose state is visible to
 * both sides. That is this table.
 *
 * `status` drives who the ball is with:
 *   open               the customer wrote, nobody has answered yet
 *   waiting_on_customer the assistant asked a question and needs an answer
 *   escalated          a person has to look; the assistant says why in the thread
 *   resolved           answered or fixed; the customer can still reply
 *   closed             read-only
 *
 * `handled_by` records who finished it (assistant | admin), because "the AI
 * resolved 40% of tickets" should be a measured claim, not a hope.
 */
export const supportTickets = pgTable(
  "support_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    subject: varchar("subject", { length: 160 }).notNull(),
    category: varchar("category", { length: 40 }).notNull().default("other"),
    status: varchar("status", { length: 24 }).notNull().default("open"),
    priority: varchar("priority", { length: 16 }).notNull().default("normal"),
    channel: varchar("channel", { length: 16 }).notNull().default("dashboard"),
    handledBy: varchar("handled_by", { length: 16 }),
    assignedAdminId: uuid("assigned_admin_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * The assistant's own confidence in its last decision, 0-100.
     *
     * Stored so an operator can sort by "least sure first" instead of reading
     * every thread, and so the claim "it escalated rather than guessed" can be
     * checked after the fact.
     */
    assistantConfidence: integer("assistant_confidence"),
    escalatedAt: timestamp("escalated_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    rating: integer("rating"),
    feedback: text("feedback"),
    transcriptSentAt: timestamp("transcript_sent_at", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("support_order_idx").on(table.orderId),
    index("support_tickets_user_idx").on(table.userId),
    index("support_tickets_status_idx").on(table.status),
    index("support_tickets_activity_idx").on(table.lastActivityAt),
  ],
);

/**
 * One message in a ticket thread.
 *
 * `trace` holds the assistant's reasoning for its own messages: the evidence it
 * read, the options it scored, what it ran and whether the fix verified. It is
 * deliberately *not* shown to the customer (the reply is), and it is the reason
 * an escalated ticket does not start the operator from zero.
 */
export const supportMessages = pgTable(
  "support_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    authorRole: varchar("author_role", { length: 16 }).notNull(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    trace: text("trace"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("support_messages_ticket_idx").on(table.ticketId, table.createdAt)],
);

/**
 * A passkey: a WebAuthn credential the customer's own device holds the private
 * half of.
 *
 * The public key is stored as base64url COSE bytes in a text column rather than
 * `bytea`, because the value is not secret and every layer of this app — the
 * preview adapter included — handles strings without a driver-specific codec.
 *
 * `counter` is the authenticator's signature counter. A credential that reports
 * a number that has not moved forward has been cloned, and the WebAuthn library
 * refuses it; keeping the value is what makes that check possible on the next
 * sign-in.
 */
export const webauthnCredentials = pgTable(
  "webauthn_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** base64url credential id, exactly as the authenticator reports it. */
    credentialId: text("credential_id").notNull().unique(),
    /** base64url COSE public key. Public by definition — never a secret. */
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    /** Comma-separated transports the authenticator advertised ("internal,hybrid"). */
    transports: varchar("transports", { length: 120 }),
    /** "singleDevice" (this phone/laptop) or "multiDevice" (synced passkey). */
    deviceType: varchar("device_type", { length: 24 }),
    backedUp: boolean("backed_up").notNull().default(false),
    /** What the customer called it, so a list of three passkeys means something. */
    label: varchar("label", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [
    index("webauthn_credentials_user_idx").on(table.userId),
  ],
);

/**
 * The challenge a WebAuthn ceremony must sign.
 *
 * Server-side and single-use on purpose. A challenge the client picks, or one
 * that can be spent twice, turns a signature into a replayable token; consuming
 * this row with a conditional update is what makes an assertion good for exactly
 * one sign-in.
 *
 * `user_id` is NULL for the username-less sign-in flow, where the authenticator
 * names the account by returning its credential id.
 */
export const webauthnChallenges = pgTable(
  "webauthn_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 16 }).notNull(),
    challenge: text("challenge").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("webauthn_challenges_challenge_idx").on(table.challenge)],
);

/**
 * One invite code per account.
 *
 * A row per account rather than a code derived from the user id: a derivation
 * can be recomputed only until it has to change, and changing it invalidates
 * every link already shared. Minted lazily, the first time the account opens its
 * invite page.
 */
export const referralCodes = pgTable("referral_codes", {
  code: varchar("code", { length: 16 }).primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * An invitation, and the reward it earned.
 *
 * `refereeId` is unique: one reward per invited account, enforced by the
 * database rather than by a code path a retry can bypass. `rewardReference` is
 * the wallet ledger reference and is unique too, so two settlement workers
 * racing over the same row cannot credit twice. `status` is
 * `pending | credited | void`, and a row stays pending until the referee has a
 * delivered order that has not been refunded.
 */
export const referrals = pgTable(
  "referrals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    referrerId: uuid("referrer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    refereeId: uuid("referee_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 16 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    qualifyingOrderId: uuid("qualifying_order_id").references(() => orders.id, { onDelete: "set null" }),
    rewardAmount: integer("reward_amount"),
    rewardReference: varchar("reward_reference", { length: 64 }).unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    creditedAt: timestamp("credited_at", { withTimezone: true }),
  },
  (table) => [
    index("referrals_referrer_idx").on(table.referrerId),
    index("referrals_status_idx").on(table.status),
  ],
);

/**
 * Where an account was created from — as salted hashes, never a raw address.
 *
 * This is the only signal that makes multi-accounting visible: two accounts on
 * one network look identical in every other table. A hash answers "same place or
 * not?" and cannot be turned back into a location from a backup.
 */
export const accountSignals = pgTable(
  "account_signals",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    ipHash: varchar("ip_hash", { length: 64 }),
    userAgentHash: varchar("user_agent_hash", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_signals_ip_idx").on(table.ipHash)],
);

/**
 * A record of something that looked wrong, and who dealt with it.
 *
 * Deliberately a log rather than a policy engine: nothing automated reads this
 * table back, so a false positive costs a customer nothing. `reviewed_at` is what
 * empties the operator's queue.
 */
export const fraudEvents = pgTable(
  "fraud_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: varchar("kind", { length: 40 }).notNull(),
    severity: varchar("severity", { length: 16 }).notNull().default("warn"),
    reasons: text("reasons").notNull(),
    amount: integer("amount"),
    reference: varchar("reference", { length: 64 }),
    ipHash: varchar("ip_hash", { length: 64 }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("fraud_events_user_idx").on(table.userId),
    index("fraud_events_kind_idx").on(table.kind),
    index("fraud_events_created_idx").on(table.createdAt),
  ],
);

export const purchaseInstructions = pgTable("purchase_instructions", {
  scope: text("scope").primaryKey(),
  content: jsonb("content").notNull(),
  revision: uuid("revision").notNull().defaultRandom(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const salesControls = pgTable("sales_controls", {
  id: integer("id").primaryKey(),
  paused: jsonb("paused").$type<string[]>().notNull().default([]),
  revision: uuid("revision").notNull().defaultRandom(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const feedChecks = pgTable("feed_checks", {
  feed: text("feed").primaryKey(),
  message: text("message").notNull(),
  warning: boolean("warning").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});
