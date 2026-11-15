# Catalogue reliability audit — 2026-11-11

## Implemented and locally verified

- Shared-snapshot reads now coalesce concurrent requests inside each instance,
  so shoppers in that instance share a single database read/lease waiter.
- Boosting catalogue now uses PostgreSQL shared snapshots in persistent deployments,
  scoped to a hash of supplier URL and credential. One shared refresh per scope;
  browser refresh cannot bypass the 30-second freshness window.
- Inbox and rental catalogues share separate snapshots, so failure in one source
  does not hide the other. Scope includes hashed account identity, never a raw key.
- Shared supplier wrapper preserves original fetchedAt, reports stale reads as
  degraded, and refuses last-good data older than five minutes. Incomplete
  refreshes cannot replace a complete value in this wrapper.
- No result-count slices were introduced; browsing retains every returned row.
- Client read-only catalogue retries, bounded deadlines, three-worker digital
  request pool and recoverable pagination are included in the working tree.
- Account categories abort on unmount; paid purchase requests are not retried by
  the catalogue helper. No browser-persistent customer data cache introduced.
- Data catalogue API/browser implementation is also pending in this branch;
  ClubKonnect purchases remain unfinished, not silently enabled.

## Inspected, no infrastructure changes

Database pool settings already bound connection counts and connection waits and
handle idle connection errors. Default max is 10 per instance, timeout 30 seconds
for an Aurora instance that may need to wake. Reducing timeouts blindly could
make cold login failures worse. Actual aggregate connection capacity and Aurora
settings were not inspected or changed. A proxy/pool sizing decision needs real
connection telemetry and authorized infrastructure changes.

## Remaining audit/verification work

- eSIM and OTP catalogue caches still have process-local components; shared
  snapshot migration and detailed provider-specific stale/partial semantics
  require further work. Do not describe all feeds as globally cached.
- FoxReload catalogue cursor/search reads require additional cross-instance
  caching audit; bounded browser concurrency is not a global supplier budget.
- Cold snapshot failure cooldown/recovery behavior needs further stress testing.
- Login/logout failure has not been reproduced with a production test identity.
- No load-capacity certification, production stress test, supplier paid call,
  infrastructure upgrade or real wallet transaction performed.
- No monitoring alerts or new operator health dashboard implemented yet.
- Large catalogue response bytes and server pagination need further measurement;
  12-card UI batches limit rendering but not every upstream response size.

## Validation

91 tests passed across 10 focused files, including shared snapshot PostgreSQL/
PGlite lease tests, snapshot policy tests, catalogue client tests and supplier/
UI regressions. Typecheck, full ESLint, production build and diff check passed.
Not the full repository test suite. These changes are not deployed at this stage.

## 2026-11-12 follow-up — local changes only

- Account category/listing and mobile-data browsers allow 65 seconds for routes
  with a 60-second execution budget. Obsolete account reads are cancelled when
  filters change or the page unmounts.
- Read-only retries are bounded and cancellable. Rate limits include a
  `Retry-After` cooldown; missing or long 429 cooldowns are not immediately
  retried. Digital browsing and live service feeds keep successful results and
  retry only failed shelves, cursors or feeds. Regional digital pages preserve
  their previous page during a failed refresh. Digital types and mobile data
  also wait for cooldowns.
- The digital catalogue distinguishes a disabled environment, an unconnected
  or rejected integration, a signed-out user and a temporary throttle/outage.
  Checkout gates and supplier request budgets have not been relaxed.
- An expired in-process account fallback is marked stale and cannot be
  republished as a fresh shared catalogue. Existing complete shared snapshots
  still remain available during refresh failures.
- Local code inspection found possible deadline and request-amplification
  problems. This does **not** establish which production failure the affected
  shoppers saw, or prove that a deployment is fixed.

### Production investigation

For each affected page, collect the page URL, approximate UTC time, environment
(production or preview), failing catalogue endpoint, HTTP status, and its
`Retry-After` header if present. Do not collect cookies, authorization headers,
API keys, account credentials or complete supplier responses. Check runtime logs
(not only deployment build events) for `Digital catalogue read failed`,
`Mobile data catalogue unavailable`, `Initial snapshot refresh failed`, or
`Shared rate-limit store unavailable`; redact any sensitive details. Check
integration configuration without exposing secret values. A 401, 429, and 503
require different follow-up and should not all be assumed to be supplier outages.

### Local validation

The production build, TypeScript and ESLint passed. The full test run passed
3,183 tests and failed four tests that also fail on the untouched base commit:
three older mobile-data UI expectations and one supplier-copy check. Focused
account snapshot, cooldown and catalogue recovery regressions passed. These
results do not verify live integrations.

This validation was performed on the working branch before production
verification. No authenticated production catalogue request or paid transaction
was performed as part of the local audit.

## 2026-11-12 app-verification investigation — local only

The previous Bitcall listing code relied on country fields on global service
rows, although the documented rows can omit them. The local adapter now reads
published country codes and requests services using `country_code`, then
rejects contradictory explicit country metadata. Empty, loading, partial and
unavailable verification feeds are presented separately. The admin stock report
uses the same country-filtered reads instead of assuming country rows contain
pools.

Before an activation, checkout independently reads the exact published offer and
checks its country, reported stock, convertible price and margin. An unreadable
or mismatched offer is refused before the paid-call marker; an ambiguous paid
response remains in review without a wallet debit or automatic retry. The
provider's documented activation body has no price-limit field, so this read is
not a price lock: a change between confirmation and activation remains possible.

Filtered catalogue attribution relies on Bitcall honoring its documented filter;
individual list pools can omit country metadata. Exact-offer confirmation avoids
a wrong-country purchase, but does not independently verify every displayed
listing. Country/offer caches, request coalescing and the throttle cooldown are
per instance, not a cross-instance provider quota; walks have bounded pages and
deadlines. No live supplier response, paid activation or production deployment
was made during this investigation. The shopper reports zero across all
countries; the authenticated production response remains unknown, so the code
mismatch is a plausible cause, not proof of the reported zero.

Local validation: 258 focused tests passed, including a synthetic provider
catalogue covering every country in the selector. This is not proof of actual
supplier coverage. Before the final country-name refinement, the full suite
passed 3,240 of 3,244 with the same four previously recorded mobile-data and
supplier-copy failures. Typecheck, lint, production build, pricing audit and diff
check also passed.

### Combined production baseline

Production subsequently moved to `26f2b08`, which includes a residential-proxy
release and migration `0046_proxy_slots.sql`; the live build log reports 48
migrations recorded. The working branch was fast-forwarded to include that
production commit before the OTP changes, so an eventual deployment would not
overwrite the proxy release. Production and main must still be checked again
immediately before promotion, since another release could land in the meantime.

The first combined full suite reported 16 failures, all reproduced against an
untouched snapshot of `26f2b08`; they include a broken `/dashboard/proxies` link
and four test fixtures that did not replay migration 0046. The fixture lists
were updated and the five financial/migration test files then passed 178/178.
The final full run passed 3,247/3,259 tests; the remaining 12 failures reproduce
on the untouched production baseline and have not been fixed. The final 19-file
catalogue, proxy and safety selection passed 321/321 tests. The combined build,
typecheck, lint and pricing audit passed. An empty supplier page that claims a
positive total, or a nonempty page claiming zero, now fails as incomplete rather
than being presented as a complete catalogue.

The Vercel configuration has `FORCE_LIVE_LISTINGS` enabled for previews. In the
live baseline it bypasses the shared financial-action guard, not just listing
reads. The new code makes Vercel preview fail that guard even when the flag is
set; it also fails closed on a Vercel production deployment with no configured
database. A simulated checkout test confirms the supplier gate is never opened
in that case. Existing older preview deployments keep their old code and require
separate attention; neither this guard nor a preview is a substitute for keeping
production database and supplier credentials out of preview. The configuration
itself was not changed.

The owner confirmed that a verified backup is available, but it was not
independently inspected. The OTP fix adds no migration; its migration files and
runner match `26f2b08`, whose build reported all 48 files recorded. No paid test
order was placed.

## 2026-11-12 listing recovery and page errors — local work only

The production catalogue route at build `82588da` has a 15-second supplier wait
and a 30-second function cap, while provider requests can take 20 seconds and a
cold shared-snapshot publication can take 30 seconds. That mismatch can reject
otherwise successful reads, but there is no authenticated incident response or
runtime trace proving it caused the reported failure. The public health endpoint
was healthy; it does not check authenticated catalogue availability.

At approximately 20:44 UTC on 2026-11-12, the public account listings and
categories endpoints both returned `catalog_unavailable`, and `/accounts`
rendered the corresponding retry message. The listings endpoint still returned
that response around 21:15 UTC. This confirms a catalogue failure at those times,
not a page crash or which upstream or storage operation failed. The authenticated
service-catalogue response and runtime logs remain unavailable.

The local route now budgets authentication, rate limiting and supplier reads
within 55 seconds, gives supplier reads up to 45 seconds, and declares a
60-second function cap. The browser wait is 65 seconds. Timeouts stop the caller
waiting rather than cancelling shared refreshes; paid operations are unchanged.
Supplier feeds load independently and on demand, with affected-feed status,
per-feed retry cooldowns and healthy results retained. A render-error boundary
provides separate, sanitized recovery from an actual page crash. Country
restoration and blocked browser storage no longer prevent browsing.

The account catalogue previously required every configured source to complete
before publishing a cold combined snapshot. Local changes retain the last
complete snapshot when one exists; otherwise they can serve a separately leased,
explicitly partial candidate containing only complete source walks. A failed
source cannot overwrite the complete snapshot, all-source failures remain errors,
and candidate caching limits repeated cold retries. Source reads are bounded at
35 seconds, stale timestamps remain visible, and checkout still rechecks the
chosen listing. This handles an isolated source failure but does not establish
that such a failure caused the observed production response.

The client validates live and mobile-data rows before rendering; malformed rows
are omitted or their unsafe checkout links are locked. Nigerian mobile-data prices
are published catalogue prices, not
checkout quotes; purchasing remains disabled. Account listings validate their
response, keep valid rows with an incomplete warning, retain same-filter results
on a failed refresh, and pause checkout until a refresh succeeds. Results for a
previous filter are hidden while another loads. Account platform shortcuts come
from the loaded page and search the whole catalogue; their names are not a stock
promise. All checkout flows still perform their server-side checks.

Validation after these local changes: production build, TypeScript, full ESLint,
pricing audit and diff check passed. The full suite passed 3,338 of 3,347 tests;
the same nine failures in dashboard navigation, public eSIM copy, pricing
availability and supplier-copy tests were reproduced on the untouched branch
base. One additional intermittent failure was traced to a cost-disclosure test
matching `900` inside a random order ID; the test now checks exact cost values
and an explicit receipt-field allowlist. PostgreSQL-compatible integration tests
confirmed partial-account recovery, lease contention and preservation of the
complete snapshot. Synthetic Chromium checks covered mobile and desktop layout,
country changes, blocked storage, independent feed recovery, malformed rows,
guarded links, account filters and failed-refresh recovery. A separate
production-mode Next fixture using the services error boundary confirmed that
retry re-fetches a failed Server Component and recovers from a client render
error. These fixtures are not live supplier or paid-checkout tests.

At initial verification, production was `dpl_38v4mH6PNeK65R226R3nfGKZUmGM` at
`82588da12e8992d0ae5eeb4521508e903cbc58b6`, while this branch was based on
`7478bf869979bf770ed95e20a65b3b70eecf8eff`. Those histories diverged: the live
tree had a proxy shop that the branch lacked, and the branch had newer OTP and
checkout work. The release candidate incorporates the production commit, restores
`/dashboard/proxies` unchanged, retains the newer OTP work, and corrects category
copy to say Number plans includes both app-specific and general offers. Migration
files and the migration runner match the previously live production tree.

On the reconciled candidate, build, typecheck, full ESLint, enforced pricing audit,
production dependency audit and 159 focused tests passed. The full suite passed
3,341 of 3,348 tests; all seven failures were among the previously observed
baseline failures. Two navigation assertions were then updated to recognize the
restored dedicated proxy shop and passed in a 42-test navigation/explorer run.
The five other failures concerned public eSIM copy, pricing availability, and
supplier-copy expectations.

During release validation a newer production commit, `2095bed`, was promoted on
the other production history. The candidate also merges that commit, retaining
its grouped service navigation, proxy shop and public-page updates alongside the
recovery and Number plans work. Data readiness copy now accurately describes the
published Nigerian catalogue while stating that checkout and delivery are not
connected. After reconciliation, 407 tests across 41 affected files passed,
including the previously failing test files; build, typecheck, lint, enforced
pricing audit and production dependency audit passed. The full suite was not
repeated after this second merge. A further production deployment was started
from `7dac2a5`, a small category-card width fix on top of `2095bed`; the
candidate incorporates it too, and 79 layout/explorer tests passed after that
merge. The migration files and runner match that production history.

No authenticated production catalogue response or paid order was obtained during
this investigation. Obtain the affected page/category, country, approximate UTC
time and sanitized error or screenshot, then correlate with runtime logs and an
authenticated, read-only catalogue response. Do not request or share credentials,
cookies, authorization headers or complete supplier payloads.

## 2026-11-12 cross-service follow-up — local only

This is a source-code audit, not a production timing measurement. Catalogue
families differ and are not interchangeable:

- Accounts: a shared combined snapshot and partial candidate exist; supplier
  pages are walked sequentially. An interrupted walk restarts at page one, so
  a large catalogue can still exhaust its request budget before publishing a
  first complete snapshot. Durable, consistency-checked resumable refresh is
  still needed; displaying globally sorted partial pages as complete would be
  misleading. Checkout independently verifies stock and price.
- Number verification: country and per-country offers use shared snapshots in
  persistent deployments. A type/shape error in the shared offer refresh prevented
  this branch from building and would have broken that refresh. The result is now
  unpacked correctly; partial walks and stale country directories cannot be
  published as healthy. Paid checkout now has an explicit independent fresh
  country and offer read, then retains its exact-offer and margin checks.
- eSIM: shared raw supplier snapshots coexist with a local priced cache; a
  failed/partial walk cannot replace the complete shared copy. Cold reads and
  multi-page supplier budgets can still delay availability.
- Rentals and free inbox listings use separately shared source snapshots; social
  boosts have a shared snapshot. Hub requests can select feeds independently.
- Mobile data uses a shared snapshot with explicit stale/incomplete status and
  remains browse-only; no unfinished payment path was enabled.
- Digital products use supplier cursor pages and bounded browser concurrency;
  category/search/cursor reads still need cross-instance caching and supplier
  quota review. Cursor pages alone do not guarantee a consistent complete global
  sort or a resumable supplier crawl.
- Residential proxy browse previously made two live supplier calls per visitor.
  It now uses a short-lived supplier-identity-scoped shared snapshot, displays a
  stale warning and supports retry after the indicated cooldown. No order or
  customer-specific data is cached. Proxy checkout continues to read the live
  provider catalogue and checks the expected price before reserving funds.
- Gift-card, subscription, airtime and other service-specific entry/quote paths
  vary; a complete provider-by-provider audit of every detail and purchase path
  remains outstanding. Do not treat the above changes as a universal pagination
  or all-catalogue fix.

Shared snapshots require the existing `catalog_snapshots` migration. A first
cold read can still wait on a supplier or a sleeping database, a missing snapshot
can still fail, and a shared cache does not remove supplier quotas or guarantee
100-user capacity. Compare p50/p95 response time and 429/5xx rates for cold and
warm reads, database pool/connection metrics, and supplier errors before changing
hosting capacity. Use a controlled staging test with no real paid actions; do not
stress production providers without authorization. Verify the active production
commit and migrations before interpreting its behaviour or promoting changes.

Local validation for this follow-up: the focused proxy, OTP, shared snapshot and
fulfilment tests passed (9 files, 102 tests); TypeScript, ESLint and production
build passed. The full suite passed 3,492 tests and failed 9: one eSIM catalogue
test and eight Telegram Stars order tests. Running those same two test files
against the untouched `b440e318` base reproduced all nine failures. This is a
local comparison, not a live supplier test. The proxy test coalesces 20 calls in
one process; it is not a 100-user load or multi-instance capacity test.

## Further investigation — current working tree (not deployed)

- Digital product, root-category and child-category supplier calls now share
  identical in-flight reads within one process, after each user's authentication
  and rate limit. Keys include the supplier identity and every page/filter
  parameter; failures (including 429 and its cooldown) propagate normally, and
  neither results nor errors are cached after completion. This does not coordinate
  across serverless instances or reduce the number of distinct searches.
- The account walker now rejects changes to total count, page count or page size
  during a walk. This detects some pagination drift but cannot detect substitutions
  with unchanged totals. **Durable resumable account refresh is not implemented**:
  a crashed or timed-out walk still restarts. Supplier page-number pagination has
  no revision token; a safe implementation needs leased, bounded persisted progress,
  a drift policy, expiry, and tests across instances before publishing. Checkout
  must continue independently verifying current stock and price.
- A previously failing Stars settlement query selected an orders column from a
  reservations-only query; PostgreSQL aborts the transaction, leaving confirmed
  deliveries in review. Settlement now looks up the hold by user and request,
  settles atomically, and requires a matching legacy debit if no hold exists.
  Unknown outcomes still hold funds and do not trigger another supplier payment.
  Three old tests were updated to assert the actual reservation model: balance
  unchanged, funds reserved, no debit until delivery. The eSIM baseline test was
  corrected to assert the current fail-closed policy after its last-good snapshot
  expires; no eSIM purchase safeguards were relaxed. These financial changes need
  review and deployment; no production order was touched or reconciled.
- A single-process Vitest fixture invoked the real digital browse route as 100
  simulated users with mocked authentication, rate limiter and a supplier delayed
  50 ms. It returned 100/100 HTTP 200, made 100 limiter checks and one supplier
  call; p50 75.7 ms, p95 75.7 ms in one isolated run. A subsequent request made
  another supplier call. Separate cursors and 429 propagation were also tested.
  No network, real supplier or purchase was involved. This is neither a browser
  test nor a production, real-database, multi-instance, cold-start or capacity test.
- Vercel's latest promoted production deployment remained `d8a7df1092e94cf835b4f537a482b0a39641f3bd`; the production build from
  `b440e318a4da83a02e631e5085f8fb9e5b4b3213` failed at OTP TS2345. Vercel's
  build log shows the migration command ran before that failed build and reported
  49 migrations recorded. The working tree fixes the type error and built locally,
  but has not been deployed. The connector exposes no runtime performance metrics;
  Speed Insights had no data. There is insufficient evidence to attribute actual
  slowness to CPU, database wake-up, a supplier, or any particular route.
- Full suite passed 362 files / 3,505 tests; an additional regression test and a hold-identity check were
  added afterward; the Stars file passed 18 tests, typecheck and targeted lint
  passed again. Full lint and build passed before those final changes; diff check
  passed afterward. No live traffic test,
  deployment, production configuration change, paid order or wallet mutation was
  made. Recheck the production commit and migration state immediately before any
  release; investigate real runtime timings and existing Stars review orders using
  authorized, read-only operational procedures before manual reconciliation.

## Further local checkout and account checks

- The account walker now rejects a product repeated across separate pages, even
  when totals are unchanged and malformed rows were skipped. A failed refresh
  retains the last complete snapshot as stale. This is one more drift signal,
  not a consistent snapshot guarantee, and is not resumable crawling.
- Boost purchase now rejects a partial, degraded, invalid-dated, or at least
  30-second-old catalogue before charging or calling the panel. Browse may still
  use the marked stale snapshot. The panel does not expose an inventory count,
  and a recent snapshot cannot guarantee that the service remains available.
- Repository review: accounts resolve individual listings before validating stock;
  Bitcall OTP re-reads the offer and requires a positive count; reviewed FoxReload
  code, eSIM, top-up and Stars purchases re-read their product and recompute price
  and quantity before debit; proxies re-read the status and plans before debit;
  Bitcall eSIM re-quotes its plan but does not report a numeric inventory. These
  are code-path observations, not a live-supplier or production verification.
  New database-backed mocked tests cover stock disappearing, being unknown or the
  product read failing between quote and checkout for the four FoxReload paths.
- Boost checkout now sends the displayed total and refuses a new order if it
  differs from the server's recalculated price. A retry of an existing order is
  resolved before the price check, including legacy attempts without an amount;
  a legacy request cannot start a new unpriced order. The browser retains its
  recovery ID after a conflict or uncertain response. This is local, not deployed;
  stale open pages may need a refresh before starting a new order.
- No live purchases, supplier calls, deployment or production changes were made
  for these additional checks. The complete outstanding list remains in
  `AUTONOMY_AUDIT.md`.
