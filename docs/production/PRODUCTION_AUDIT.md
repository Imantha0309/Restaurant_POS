# Production Audit — LankaServe RMS Windows POS

Scope: production reliability of the existing Windows Electron POS on branch `vertion2.0`. No Android, LAN sync, Bluetooth, UI redesign, architecture migration or production-database work. Step 1 changes were left untouched and are listed separately below.

## 1. Method and constraints

- Read-only audit followed by small, verifiable fixes grouped by severity.
- All experiments used disposable databases in OS temp directories; no real restaurant database (`restaurant_pos.db`) was opened, modified, reset or deleted.
- All permission checks were evaluated against direct service calls and direct IPC handler code, not only renderer UI gating.
- `graphify` and `semble` are unavailable in this environment; `Select-String` / `grep` were used as documented fallback.
- Physical receipt printer / thermal hardware was **not** tested. Only layout dimensions, print request payloads and error propagation in code were inspected.

## 2. Baseline before production fixes

`npx tsc -b`, `npm run electron:compile`, `npm run lint -- --deny-warnings` passed. All existing suites passed after the two stale baseline test expectations were repaired in Step 1 (`tests/access.test.ts`, `scripts/test/staff-test.cjs`).

## 3. Area-by-area audit summary

| # | Area | Verdict | Reference |
| --- | --- | --- | --- |
| 1 | Authentication / login | Password + PIN scrypt hashing, 4 h/12 h sessions, 5-failure lockout, hashed session tokens. Found cross-branch PIN set/unlock gap (BUG-005). | `electron/services/auth-service.ts` |
| 2 | Owner account creation | `setupOwner` transactional `COUNT(*) FROM users` check, `SETUP_CLOSED`, role assignment, audit. No defect found. | `auth-service.ts:setupOwner` |
| 3 | User management | Create/update/deactivate/resetPassword validate roles, emails, employee IDs and branch scope. `setPin` / `unlockUser` were missing branch checks (BUG-005). | `auth-service.ts` |
| 4 | RBAC | 11 roles / 66 permissions; `requirePermission`, `requireAnyPermission`, `assertCanAssignRoleKey`, immutable system roles, no owner escalation. No defect found. | `electron/services/rbac-service.ts`, `scripts/test/rbac-test.cjs` |
| 5 | Restaurant / branch permissions | Most services use `assertBranchAccess` / `branchFilterClause`. Delivery and KDS IPC handlers bypassed branch checks (BUG-006). | `electron/ipc/index.ts:283-295` |
| 6 | POS order creation | `createPosSale` recomputes totals in integer cents from lines + settings and `counters` numbering is atomic. Missing negative-price / safe-integer validation (BUG-002). | `electron/services/pos-sales-service.ts`, `counters-service.ts`, `numbering.ts` |
| 7 | Billing calculations | Shared engine `electron/shared/billing.ts` used by renderer and main; `subtotal → service charge → tax → discount → cash rounding`; tampered totals rejected. No rule change made. | `electron/shared/billing.ts`, `billing-service.ts`, `tests/billing.test.ts` |
| 8 | Discounts and taxes | Discounts capped at subtotal+charges+tax; screen cannot grant a discount on POS. Existing business rules verified, not altered. | `electron/shared/billing.ts`, `electron/services/settings-service.ts` |
| 9 | Payment processing | Cash tendered must cover total. Non-cash under-tender was previously accepted with `payment_status='paid'` (BUG-004). UI `CheckoutDialog` disables submit while `busy`; no server-side idempotency key yet (RISK-001). | `pos-sales-service.ts`, `src/features/pos/components/CheckoutDialog.tsx` |
| 10 | Refunds / cancellations | **P0 100× table-order refund over-limit** (BUG-001); refund branch misattribution (BUG-003). Sale refund path and order status transitions verified. | `electron/services/refund-service.ts`, `table-orders-service.ts` |
| 11 | Inventory deductions | **Missing feature (MISS-001):** no deduction in `pos-sales-service.ts` or `table-orders-service.ts`; `inventory-service.ts` only manages manual stock counts; `product_recipes` stored but unused. | `inventory-service.ts`, `products-service.ts` |
| 12 | Stock adjustments | Manual create/update/delete with non-negative quantity checks and audit; no movement ledger. Concurrent writes use direct UPDATE, no transactional delta. | `inventory-service.ts` |
| 13 | Table management | Floor, zones, reservations, merge/split, order status transitions inside `sqliteAdapter.transaction`; covered by `test:tables` 20/20 and `test:tables:lines` 5/5. | `tables-service.ts`, `reservations-service.ts`, `table-orders-service.ts` |
| 14 | Kitchen Order Tickets (KOT) | Kitchen Display workflow (`kitchen:board`, `kitchen:advance`, `tableOrders:sendToKitchen`) verified; duplicate send prevented by `kitchen_status='new'` filter. **Physical KOT printing is missing (MISS-002).** | `kitchen-service.ts`, `src/features/kitchen/KitchenPage.tsx` |
| 15 | Receipt printing | 58 mm (48 mm content) and 80 mm (72 mm content) widths in `App.css`; `@page` height measured from DOM; IPC clamps height 40–1000 mm; reprint from `bill-archive`. No dimension defect found; hardware untested. | `src/App.css`, `PrintReceiptDialog.tsx`, `electron/platform/receipt-print.ts`, `electron-runtime.ts` |
| 16 | Cash management | `tendered_amount_cents` / `change_amount_cents` recorded on `pos_sales`; no cash drawer/shift-closing schema or service (MISS-003). | `pos-sales-service.ts` |
| 17 | Reports / dashboards | **Signed-in reports always displayed hard-coded demo sales and top-item figures** (BUG-007). Additionally, live summary uses at most 6 recent table orders and excludes POS sales (RISK-002). | `src/features/reports/ReportsPage.tsx`, `tables-shared.ts` |
| 18 | Database transactions | Most financial writes use `sqliteAdapter.transaction`; counters rolled back with sales. Delivery IPC handlers still issue direct non-transactional SQL (RISK-003). | `database-adapter.ts`, `pos-sales-service.ts`, `electron/ipc/index.ts` |
| 19 | Backup / restoration | `WAL`, `synchronous=FULL`, `foreign_keys=ON`; backup integrity validated via readonly SQLite + `schema_migrations`; restore confined to backup directory with pre-restore copy and WAL/SHM cleanup. Verified by `test:foundation` and `test:settings`. | `electron/services/backup-service.ts`, `electron/platform/sqlite-maintenance.ts`, `database/index.ts` |
| 20 | Error handling | `handleIpc` / `handleIpcAsync` + `AppError` user messages, generic internal errors; unexpected exceptions do not leak internals. Pull sync catches errors and sets status/backoff. | `electron/services/error-handling.ts`, `sync-service.ts` |

## 4. Severity classification

- **P0 — Critical:** financial loss, security breach, data corruption.
  - BUG-001 (table-order refund 100× over-limit) — **Fixed**
  - BUG-002 (negative POS line price / unsafe cents) — **Fixed**
- **P1 — High:** broken or unreliable important functionality.
  - BUG-003 (refund branch misattribution) — **Fixed**
  - BUG-004 (non-cash under-tender accepted as paid) — **Fixed**
  - BUG-005 (cross-branch PIN set / unlock) — **Fixed**
  - BUG-006 (cross-branch delivery/KDS IPC access) — **Fixed**
  - BUG-007 (demo financial figures in signed-in reports) — **Fixed**
  - MISS-001 (automatic inventory deduction) — **Documented, awaiting business decision**
  - MISS-002 (KOT printing) — **Documented, awaiting business decision**
- **P2 / P3 — Medium / Low:**
  - RISK-001 (no server-side POS sale idempotency key), RISK-002 (reports source limited to 6 recent table orders, excludes POS sales), RISK-003 (delivery IPC direct SQL), MISS-003 (cash drawer/shift closing). Documented; not changed in this urgent pass.

Detailed reproduction steps, exact paths and statuses are in `BUG_REPORT.md`.

## 5. Step 1 vs production stabilization change separation

**Step 1 (pre-existing uncommitted work, not modified by this pass):** `electron/platform/*`, `database/migrations/037_multi_device_readiness.sql`, `electron/services/device-identity-service.ts`, `docs/multi-device/*`, `docs/PROJECT_GUIDE.md`, `tests/architecture.test.ts`, `scripts/test/platform-test.cjs`, `scripts/test/run-platform-test.cjs`, `npm run test:platform`, and Electron decoupling edits in `main/index.ts`, `ipc/index.ts`, `services/products-service.ts`, `services/sync-service.ts`, `services/backup-service.ts`, `PrintReceiptDialog.tsx`, `TablesPage.tsx`, `tests/access.test.ts`, `scripts/test/staff-test.cjs`, `package.json` (`test:platform`).

**Production stabilization changes (this pass):**
- `electron/services/refund-service.ts` — BUG-001, BUG-003
- `electron/services/pos-sales-service.ts` — BUG-002, BUG-004
- `electron/services/auth-service.ts` — BUG-005
- `electron/ipc/index.ts` — BUG-006 (branch isolation on existing Step 1 modified file)
- `src/features/reports/ReportsPage.tsx` — BUG-007
- `scripts/test/production-regression-test.cjs`, `scripts/test/run-production-regression-test.cjs`, `package.json` (`test:production`)

No branch switch, commit, push or merge was performed.

## 6. Known audit limitations

- `npm run build` and `npm run electron:build` were **not run** on `vertion2.0` per `RULES.md` (production builds only from `main` after `git switch main && git pull --ff-only`).
- `test:ipc` stalls headlessly; `test:tables:ui` and `test:settings:ui` always exit 0 and need interactive desktop inspection.
- No physical thermal printer, barcode scanner or cash drawer was connected or tested.
- No end-to-end multi-process crash injection was run; WAL/recovery was reviewed and disposable backup/restore tests were executed.
