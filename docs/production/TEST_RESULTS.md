# Production Stabilization Test Results

Branch: `vertion2.0`. No branch switch, commit, push or production build. All service tests ran under Electron's Node (`ELECTRON_RUN_AS_NODE=1`) against disposable temp databases; `npm test` (Vitest) covers pure shared/renderer logic.

## 1. Type-check, compile and lint

| Command | Result |
| --- | --- |
| `npx tsc -b` | PASS (exit 0) |
| `npm run electron:compile` | PASS (exit 0; CommonJS emitted to `dist-electron/`) |
| `npm run lint -- --deny-warnings` | PASS (exit 0; 0 errors, 0 warnings) |
| `npm run build` | NOT RUN — prohibited on `vertion2.0` by `RULES.md` |
| `npm run electron:build` / `electron:package` | NOT RUN — prohibited on `vertion2.0` by `RULES.md` |

## 2. Full existing test sweep (after final fix)

| Command | Result |
| --- | --- |
| `npm test` (Vitest) | 58/58 passed (6 files; includes 4 pending-checkout persistence tests) |
| `npm run test:production` (new) | 12/12 passed (4 production-stabilization + 8 POS idempotency cases) |
| `npm run test:platform` (Step 1) | 5/5 passed |
| `npm run test:foundation` | 18/18 passed |
| `npm run test:products` | 15/15 passed (exit 0, 0 FAIL lines) |
| `npm run test:tables` | 20/20 passed |
| `npm run test:tables:lines` | 5/5 passed |
| `npm run test:pos` | 12/12 passed |
| `npm run test:inventory` | 8/8 passed |
| `npm run test:staff` | 9/9 passed |
| `npm run test:sync` | 12/12 passed (exit 0, 0 FAIL lines) |
| `npm run test:settings` | 11/11 passed |
| `npm run test:access` | 18/18 passed |
| `npm run test:rbac` | 17/17 passed (exit 0, 0 FAIL lines) |
| `npm run test:phase3` | 11/11 passed |
| `npm run test:demo-accounts` | 3/3 passed |
| `npm run test:time` | 6/6 passed |

No existing test was disabled, skipped or weakened. Two stale baseline expectations were corrected in Step 1 before this pass (`tests/access.test.ts`, `scripts/test/staff-test.cjs`).

## 3. New targeted regression tests

`scripts/test/production-regression-test.cjs` + `scripts/test/run-production-regression-test.cjs` (`npm run test:production`):

1. **Table-order refund cap + branch stamping** — inserts a paid order (Rs. 100 = 10,000 cents, `branch_id=2`); rejects a Rs. 500 refund with `VALIDATION_ERROR`; accepts Rs. 40 partial and remaining Rs. 60; checks `refunds.amount_cents`, `refunds.branch_id`, `table_orders.payment_status='refunded'` and rejects another refund.
2. **Negative POS line price rejected** — +100 and -50 lines with total 50 fail with `VALIDATION_ERROR`; no `pos_sales` row created.
3. **Cross-branch manager PIN/unlock denied** — BR1 manager gets `FORBIDDEN` for `setPin` and `unlockUser` against a BR2 cashier.
4. **Transaction rollback** — forced throw inside `sqliteAdapter.transaction` after `numbering.nextReceiptNo()` leaves `counters.value` unchanged.

POS sale idempotency cases (added in the idempotency task; full design in `docs/production/POS_SALE_IDEMPOTENCY.md`):

5. Three identical submissions with one key create one sale (same ID/receipt/barcode; one line set, barcode, audit; no extra counter).
6. Two simultaneous identical requests (`Promise.all`) create one sale.
7. Same key reused with different total or lines returns `IDEMPOTENCY_CONFLICT`.
8. Branch isolation (`FORBIDDEN`) and actor identity (`IDEMPOTENCY_CONFLICT`) on replay.
9. Two different keys from the same cashier create distinct sales/receipts/barcodes.
10. Forced mid-transaction failure aborts cleanly (no sale row for key, counter rolled back) and a retry with the same key succeeds once.
11. SQLite rejects duplicate `idempotency_key` with `SQLITE_CONSTRAINT_UNIQUE`.
12. Close/reopen DB (app restart), changed tax setting, same key replay returns original sale; one row for the key.

## 4. Verified by existing suites (no new test needed)

- Billing integer cents, service charge/tax/discount/rounding, tampered total rejection: `tests/billing.test.ts`, `test:pos`.
- Counter numbering uniqueness and rollback on rejected sale: `test:pos`.
- Sale refund cap and audit: `test:pos` case 12; sale/order refund RBAC and cross-branch denial: `test:rbac`.
- Backup creation, validation, corrupt backup rejection, restore roundtrip, pre-restore integrity: `test:foundation` cases 12–13b, `test:settings` cases 9–10.
- Owner setup, scrypt/PIN/lockout/sessions, demo accounts, role/branch permission matrix: `test:access`, `test:rbac`, `test:demo-accounts`.
- KOT/KDS workflow (send only unsent lines, duplicate-send rejection, advance/undo/serve, POS kitchen ticket auto-close): `test:tables` cases 17–19.
- Migration 037 fresh + legacy upgrade, UID backfill/triggers, unchanged cloud triggers, device identity, platform fallbacks: `test:platform`, `test:foundation`.
- Cloud sync protocol, tokens, policies, admin auth: `test:sync`, `test:phase3`.

## 5. Honestly untested areas / environment limits

- **Physical hardware not tested:** thermal receipt printer (58 mm/80 mm paper feed, cutter, disconnect), barcode/QR scanner, cash drawer. Only CSS dimensions, `@page`/`pageSize` values, reprint archive and printer error message handling were inspected in code.
- **`npm run test:ipc`** (hidden Electron window) stalls in this headless environment. Direct IPC-level UI/permission execution of BUG-006 fixes was verified by code review + compiled output, not by a live window.
- **`test:tables:ui` / `test:settings:ui`** always exit 0 even on failure and require an interactive desktop; not used as proof.
- **No full UI automation** for `ReportsPage.tsx` empty-state change (BUG-007); verified via TypeScript compile and lint only.
- **Real crash injection** (killing the app mid-write) was not performed; WAL + `synchronous=FULL` configuration and disposable backup/restore/rollback paths were verified.
- **Automatic inventory deduction and KOT printing** are not implemented; no tests exist for them (see `BUG_REPORT.md` MISS-001 / MISS-002).
- **Complete pre-deployment regression** on `main` with production build artifacts is still required (see `DEPLOYMENT_CHECKLIST.md`).
