# Changelog

All notable changes to **Tabi（旅本）** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0] - 2026-12-10

Milestone 2 (`v1.0.0` → `v2.0.0`) completes the full field-ready travel companion upgrade across PR #1–#9 with zero additional paid cloud services.

### Added
- **Night Flight Dark Mode & Scanner-Safe Surface (PR #1)**:
  - Device-local `system` / `light` / `dark` theme engine (`tabi_theme` cookie + `localStorage` sync) with SSR anti-FOUC script and zero Hydration warnings.
  - `.scanner-safe` high-contrast `#FFFFFF` / `#111111` non-inverted surface for barcodes, local address cards, and `@media print`.
  - Pure CSS dark-mode filter on OpenStreetMap tiles (`.leaflet-tile-pane`) preserving marker/route colors.
- **Itinerary Operations, Locals Card & Plan B (PR #2, `0006`)**:
  - Fullscreen `.scanner-safe` Locals / Taxi address card with M1 address fallback and sanitized `tel:` link.
  - Multi-day lodging & overnight flight span banners, booking status stamps (`unbooked`, `booked`, `waitlist`, `cancelled`), single-day copy, whole-day swap (preserving span banners), and Plan B drawer with atomic swap.
- **Snow Weather, Transit Cards, Quick Import & Multi-Day Map (PR #3, `0007`)**:
  - Open-Meteo weather integration (snowfall, snow depth, apparent temp, wind gusts, sunrise/sunset, >16-day historical reference, and Plan B weather alert badges) with 10km coordinate rounding cache and silent degradation.
  - Structured `transit_meta` cards, leg distance & time-overlap warnings, SSRF-hardened Google Maps URL resolver, plain-text batch import, multi-day route map layers (`DAY_ROUTE_COLORS`), and persistent `trip_pins`.
- **Ticket Vault v2, Emergency Card & Packing Checklist (PR #4, `0008`)**:
  - Dedicated flight & lodging structured ticket fields, client-side SVG rendering for QR / Code 128 / Aztec / PDF417 barcodes, and offline browser-only barcode/image decoder (`@zxing/browser`).
  - Emergency info & quick links dialog, personal vs. shared packing & pre-trip todo checklist with cross-trip template copy (strictly excluding other users' personal items).
- **3-Tier FX Engine, Advanced Splits & Per-Currency Settlements (PR #5, `0009`)**:
  - Strict per-currency settlement groups and partial settlement tracking (`settlements`), 3-tier FX resolution (expense override → trip locked rate → Frankfurter reference), multi-payer (`expense_payers`), equal/ratio/exact splits, tax/service fee, personal-only expenses (`is_personal`), budget dashboard, formula-injection-safe CSV export, and `.scanner-safe` printable ledger.
- **Shopping & Proxy-Buying Tracker (PR #6, `0010`)**:
  - Personal/shared shopping tracker with target store, proxy recipient, budget/actual amounts, Tax-Free flag, and transactional one-way idempotent conversion to expenses (`409` duplicate guard, defaulting proxy items to `is_personal: true`).
- **Collaboration Safety, Activity Logs & Companion Share (PR #7, `0011`)**:
  - Fine-grained optimistic locking (`409` conflict preserving user draft with reload/overwrite options), privacy-filtered `trip_activity_logs`, password-protected & expiring `/share/[token]` with Companion large-text view mode, owner-only JSON backup export, and Neon-backed fixed-window rate limiting.
- **In-Trip Command Search, Custom Print & Dashboard Grouping (PR #8)**:
  - `Cmd+K` / mobile in-trip command search across accessible entities, customizable `@media print` section toggles (private tickets & personal expenses forced OFF by default), and `/trips` ongoing/upcoming/archived grouping with year & keyword filters.
- **M2 Hardening, Full E2E Regression & Release Prep (PR #9)**:
  - Expanded offline viewer `/offline` with 6-module snapshot coverage (itinerary & span banners, `.scanner-safe` locals card, emergency card, multi-format barcode tickets, personal/shared packing list, and expenses summary).
  - End-to-end Milestone 2 release regression suite (`tests/e2e/m2-release-regression.spec.ts`) with 100% mocked external HTTP and 390px viewport audits.

### Changed
- **PWA Cache Upgrade (`public/sw.js` & `src/lib/offline-cache.ts`)**: Upgraded Service Worker caches to `tabi-cache-v2.0.0` / `tabi-shell-v2.0.0`, added `expensesSummary` snapshot persistence, and enforced full same-origin Cache Storage wipe (`caches.keys()`) on sign-out.
- **Offline Graceful Degradation**: Added explicit offline notices and request guards across Open-Meteo weather strips, Frankfurter FX settings, Activity Log drawer, and Google Maps short-URL quick import.
- **Package Version**: Bumped `package.json` version to `2.0.0` and synchronized `README.md`, `docs/MILESTONE_2_PLAN.md`, and `docs/DESIGN.md`.

### Performance
- Eliminated N+1 per-row `UPDATE` loop in `persistContainerOrder` (`src/services/itinerary.ts`) by replacing it with a single batched SQL `CASE` update, and replaced vote row fetching in `toggleWishlistVote` with `COUNT(*)`.
- Fixed missing `WHERE` filter (full `user` table scan) in `listTripInvitations` (`src/services/collaboration.ts`).
- Converted `listUserTrips` (`src/services/trips.ts`) day/item statistics from full-row scans to SQL `GROUP BY` aggregations.
- Avoided redundant `user` table query in `getTripExpensesOverview` (`src/services/expenses.ts`) when all settlement users are already present in trip members.

## [1.0.0] - 2026-12-01

Initial Milestone 1 release covering Phase 1–4 core collaborative trip planning, Better Auth authentication, RBAC invitations, Leaflet route map, expense splitting, private/shared ticket vault with SVG QR codes, public share & clone, `.ics` calendar export, print layout, PWA offline shell, and Playwright E2E suite.
