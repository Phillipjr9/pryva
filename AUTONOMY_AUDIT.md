# API fulfilment and autonomy audit

Scope: repository code, not a production configuration or live supplier
verification. These changes have not been verified in production.

## Current code coverage

| Product family | Repository evidence | Outstanding work |
| --- | --- | --- |
| App verification / OTP numbers | Bitcall catalogue, fresh checkout recheck, supplier activation and code polling exist. Rental path is separate. | Verify actual provider access and limits, improve durable polling and ambiguous-order reconciliation. |
| Accounts marketplace | API adapters for Bulkacc and Accszone and a marketplace routing policy exist. Policy also knows a hand-prepared queue. | Confirm each listed item's actual source; avoid describing manual fulfilment as API. Durable resumable catalogue crawling remains unfinished. |
| eSIM | Bitcall order flow and status sweep exist; a separate FoxReload eSIM path is gated and unverified. | Validate supplier delivery formats, regional terms, recovery and live configuration before enabling each offer. |
| Social boosts | SMM API for catalogue, order creation and status exists. | Provider create is non-idempotent and ambiguous/partial outcomes require review. Recipient profile verification is not implemented. |
| Residential proxies | Fleexa catalogue and purchase path exist, with separate slot extraction. | Verify live status, extraction and reconciliation; do not treat a configured credential as a successful order. |
| Telegram Stars | FoxReload product-specific quote, purchase and status paths exist; default disabled. | Verify account-specific supplier contract and mock before enablement; automatic recipient preview is missing. Local Stars settlement fix is not deployed. |
| Digital codes, subscriptions, games and top-ups | FoxReload read-only catalogue and selectively gated checkout paths exist. Coverage and terms differ per product. | Do not enable the whole feed: individually review product contract, region, identifier requirements, pricing, stock, delivery and safe reconciliation. Some catalogue listings have no purchase path. |
| Mobile data / airtime | ClubKonnect catalogue integration exists; readiness and purchase route say checkout/delivery are not connected. | Confirm a contracted API and documented, testable order/status/refund behavior, then implement and test fulfilment before taking payment. |
| Prepaid and finance | Catalogue browsing only; no current product order route. | Requires a suitable authorized supplier, risk/compliance review and tested fulfilment. |
| Email OTP | Free temporary inbox exists; paid inbox durations are not mapped. | Map and verify a paid supplier contract if paid inbox products are intended. |

## Automation gaps and safeguards

- `vercel.json` schedules the nightly orchestrator once per day. The orchestrator
  has multiple independent sweeps, but there is no evidence here of continuously
  running workers or of successful live cron execution. A missed run, a 60-second
  execution limit, supplier budgets and backlog growth all need measurement.
- Durable jobs should use bounded batches, lease/claim semantics, checkpoints,
  idempotent status reads, alerting for missed runs and queue age, and a cadence
  appropriate to each supplier and hosting plan. Never retry a paid supplier call
  just because its response was lost.
- Purchases must continue to enforce customer authentication, live product terms,
  price/margin/stock rechecks, atomic wallet protection and durable attempt IDs.
  Only verified terminal no-purchase outcomes may be automatically refunded;
  unknown outcomes stay in review until authoritative evidence is available.
- Monitor supplier funding, FX staleness, quota exhaustion, catalogue freshness,
  database, job success, pending/review age, payment reconciliation and alerts.
  Alerts alone do not resolve problems unless someone or an authorized service
  responds. Funding, supplier accounts, disputes, account access and regulations
  prevent an unconditional promise of zero human involvement.
- Customer-facing readiness must reflect each individual item's actual source and
  purchase capability, not simply a configured key or a browsable catalogue. Avoid
  enabling an unfinished product to make the site look autonomous.

## Suggested staged delivery

1. Build an operator-visible, non-secret product/source/fulfilment matrix and
   missing-job/age alerts; verify against current production without reading or
   displaying credentials. Include supplier funding and FX freshness.
2. Improve durable status polling and evidence-based reconciliation for each
   existing API integration. Keep unknown payment outcomes fail-closed.
3. Finish account crawl progress with a bounded leased checkpoint and a conservative
   pagination-drift policy; the supplier's page-number API has no revision token,
   so a consistent point-in-time snapshot cannot be guaranteed.
4. Add missing product contracts and integrations family by family using documented
   supplier APIs, test fixtures and explicit approved terms; keep incomplete entries
   browse-only. Never create or fund a supplier account without authorization.
5. Run reproducible sandboxed tests, including concurrent requests, timeouts,
   supplier throttling, lost responses, ledger invariants and operational recovery;
   validate deployment and actual metrics before claiming production reliability.

No live paid orders, supplier funding, automatic feature enablement, deployment,
or production configuration changes were performed during this audit.

## Purchase-unblocking follow-up

Reviewed, enabled code, top-up and digital eSIM listings can now open their
existing fresh-quote screen even when the browse snapshot says out of stock or
unknown. The snapshot remains labelled accurately; malformed/contradictory
browse data is not unlocked, and unreviewed listings remain paused. Quote and
purchase re-read the supplier contract and refuse unavailable stock without a
wallet debit. The browse stock-only filter can still hide unavailable and unknown
listings until cleared. This change is local and does not approve products,
configure suppliers, enable live sales, or guarantee availability.

Other blockers remain: data/airtime and prepaid have no wired purchase flow;
OTP checkout requires a supported country plan and a confirmed offer; the
selective digital paths require approved products and explicit configuration;
other families require a configured and responsive supplier. Removing those gates
alone would not supply or safely settle orders. Production configuration and live
supplier behaviour have not been verified.
