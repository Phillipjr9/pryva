# Marketplace trust checklist

An unchecked item remains open. Record commit, environment, date and evidence before closing a phase. Local fixtures do not prove production access. Never record credentials, customer details or OTPs. No paid supplier tests or production changes without approval.

## 20 — Supplier readiness (in progress)
For each row verify settings, authenticated access, current catalogue, stock/price/margin and pause controls, sufficient funds where applicable, then controlled fulfilment and failure recovery. Record each separately; missing evidence means unknown. Use sandbox first. Verify duplicate protection, ledger and reconciliation before releasing sales.

- [ ] Bitcall SMS OTP: Nigeria first, then other supported destinations; verify code delivery and expiry.
- [ ] Bitcall eSIM: plans, activation and private delivery.
- [ ] Fleexa rentals, inbox and proxies: inventory, activation, expiry.
- [ ] SMM: quantity bounds, delivery, partial orders.
- [ ] BulkAcc then AccsZone: independent availability, warranty and protected delivery.
- [ ] FoxReload: vouchers, eSIM, direct/login top-ups, Telegram Stars separately.
- [ ] ClubKonnect data and airtime: keep checkout disabled pending authenticated quotes and reversal evidence.

## Dashboard phases — complete in order
- [ ] 21 Overview and sidebar: wallet actions, search, popular and recent services, active orders, transactions, account links.
- [ ] 22 Service-specific pages and consistent cards: product, region, stock, Naira price, verified timing, useful errors and help.
- [ ] 23 Indexed universal search: cross-category results, no supplier calls per keystroke, privacy and stale data checks.
- [ ] 24 Active orders: protected delivery, copy, expiry, status and recovery.
- [ ] 25 Checkout: totals and balances, fund and return, revalidate quote, prevent duplicate charges.
- [ ] 26 History: filters, delivery, receipts, reorder, disputes and moderated reviews.
- [ ] 27 Mobile: five destinations, compact filters, sticky actions, focus, overflow and back navigation.
- [ ] 28 Performance: cache isolation, request counts, pagination, lazy loading and Vercel usage.
- [ ] 29 Regression: desktop/mobile journeys, permissions, money integrity, supplier outages, build, staging, backup and rollback. Reconcile with LAUNCH_READINESS.md before release.
