# Pryva launch readiness — 16 December 2026

**Decision: ready for controlled staging, not cleared for live payments.**
No production migration, deployment, payment, supplier purchase or restore was performed. The browser run used a local production build and an ephemeral database, not a hosted staging environment.

## Evidence

| Check | Result | Limits |
|---|---|---|
| Customer browser smoke | 57 non-parameterized routes × 375 and 1366 px; 114 visits | No detected document overflow, JS exceptions, blank pages or generic error screens. Does not exercise every control or validate visual design. |
| Internal links | 85 distinct destinations checked with HEAD, no 4xx/5xx | Redirects counted as reachable, not followed. Excludes API/admin and external links. |
| Account lifecycle | Signup, logout, login returned 200. Reset request returned 503. | Mail intentionally unavailable; actual verification and reset links untested. |
| Mobile navigation | Social category, browser back, browse all and command search passed | Local dashboard 272 KiB/26 requests; marketplace 273 KiB/25 requests. Not a hosting cost measurement. |
| Workflow regression | 378 tests across 36 files passed | Admin, payments, wallet holds, checkout, orders and support; embedded databases and fixtures, not live transactions. |
| Previous full regression on application code | 3,573 tests across 373 files passed; production build, lint, typecheck passed | The new smoke script was separately linted and exercised. |

## Release gates — record evidence and named approver for each

1. **Infrastructure:** confirm project, environment, database identity, migration ledger, access roles, storage policies, allowed domains, runtime region and billing alerts. Do not assume an accessible project is Pryva. Use distinct staging secrets and isolated data. Verify the previous release can be redeployed.
2. **Recovery:** take a private encrypted backup and managed recovery point. Verify checksums; restore a copy into an isolated disposable database with all outbound actions off. Compare ledger totals, reserved balances, order counts, ticket ownership and migration versions. Record recovery time. See OPERATIONS.txt.
3. **Schema:** compare `schema_migrations.filename` with every top-level SQL file. Review all missing entries, particularly 0048_purchase_instructions.sql, 0049_sales_controls.sql and 0050_order_support.sql. The migration runner applies *all* pending files. Run `npm run db:migrate` only against the approved staging target first. Verify trigger behavior, permissions and compatibility with both application versions. Stop on any discrepancy. Repeat in production only with explicit approval, before new code receives traffic.
4. **Identity and email:** use controlled test inboxes for verification, password reset, expired links, session revocation and receipts. Confirm admin MFA, access denial for non-admin users, notification delivery and audit entries. Never put secrets in the report.
5. **Financial staging:** use approved sandbox credentials and signed test webhooks; keep preview financial blocks intact. Verify duplicate and delayed events, withdrawal review, refund limits, referral credits and reconciliation. Compare spendable balance, holds, ledger and receipt after each scenario. A repeated request must not issue a second purchase or debit.
6. **Products:** for each enabled lane verify account access, actual cost, currency, margin, stock, delivery, failure handling, pause/resume, expiry and customer instructions. Check dynamic order, receipt, support, product and blog URLs using seeded records. Review support escalation, warranty display and replacement decisions. Keep any unverified lane disabled. Mobile data and airtime must remain browse-only: leave both CLUBKONNECT_MOBILE_ENABLED and CLUBKONNECT_RECOVERY_ENABLED unset until the prerequisites in CLUBKONNECT_INTEGRATION.md are met, including verified quote, recipient and reversal contracts. The public purchase endpoint is still disabled.
7. **Operations:** confirm cron authentication, alerts, queue backlog limits, customer support coverage, incident contacts and response times. Establish a baseline for database connections, query load, hosting requests and supplier failures. Confirm no private data in logs or browser payloads. Require explicit release approval.

## Rollout and rollback

- Record the approved revision, prior known-good release, database recovery point, operator and start time. Freeze unrelated changes. Start with approved lanes only and observe the first transactions end to end.
- On incorrect charges, credential disclosure, missing orders, duplicate delivery, unexplained balance drift or sustained errors, stop new sales for affected lanes immediately. If switches are unavailable, block new purchase traffic at the deployment layer. Keep existing order access, signed payment notifications and safe reconciliation available.
- Roll back application code only to a schema-compatible release. Verify pauses remain enforced across versions. Preserve the migration ledger and all transaction evidence. Never drop new columns or restore an older financial database over later payments as an automatic rollback.
- Reconcile in-flight transactions against authoritative payment and supplier records by reference. Do not resubmit uncertain orders or release ambiguous holds. Verify balances, delivery, customer notifications and admin access before reopening. Document impact, corrective action and approval.

## Reproducing the local smoke check

Use a clean isolated production build on localhost:3000, without persistent database, mail, supplier or payment configuration. The script creates a disposable shopper. With `playwright-core` available to Node and `CHROMIUM_PATH` pointing to the installed Chromium executable, run `PRYVA_ISOLATED_PREVIEW=1 node scripts/check-launch.mjs`. The expected 503 is specific to this mail-disabled fixture; it is **not** a passing staging recovery result. Run `scripts/check-dashboard-budget.mjs` with the same environment for transfer budgets.
