# Production Deployment Checklist — LankaServe RMS Windows POS

Current state: branch `vertion2.0`, uncommitted Step 1 + Step 2 changes, no commit/push/merge, no production build. This checklist is the gate for deploying to a real restaurant PC.

## 1. Blocking decisions before deployment

- [ ] **Automatic inventory deduction (MISS-001):** decide whether sales must deduct stock/recipes and, if so, the exact timing (order send / serve / payment) and refund restoration rule. Current build does **not** deduct stock.
- [ ] **KOT printing (MISS-002):** decide whether paper KOTs are required. Current build has KDS display only; no KOT print channel/template.
- [ ] **Cash drawer / shift closing (MISS-003):** confirm whether required at launch (currently no cash ledger).
- [x] **Idempotency key for POS sales (RISK-001):** implemented on migration 038; duplicate/replay/conflict/rollback/restart tests passed (`npm run test:production` 12/12). Pending checkout intent is persisted in localStorage for restart recovery (see `POS_SALE_IDEMPOTENCY.md`).
- [ ] **Reports data source (RISK-002):** confirm that limited recent-order reports are acceptable for launch; POS sales are omitted from reports.

## 2. Branch and build gate (`RULES.md`)

- [ ] Commit/review Step 1 and production-stabilization changes separately (keep changes distinguishable).
- [ ] Only after approval: `git switch main && git pull --ff-only` and merge/rebase reviewed changes on `main`.
- [ ] On `main`, run and record:
  - `npm run build`
  - `npm run electron:build`
  - `npm run lint -- --deny-warnings`
  - `npm run electron:package` (Windows portable x64) if packaging for deployment
- [ ] Run the full regression sweep on `main` (`npm test`, `test:production`, `test:platform`, `test:foundation`, `test:products`, `test:tables`, `test:tables:lines`, `test:pos`, `test:inventory`, `test:staff`, `test:sync`, `test:settings`, `test:access`, `test:rbac`, `test:phase3`, `test:demo-accounts`, `test:time`) and attach actual output.
- [ ] If interactive desktop is available, run `npm run test:ipc`, `npm run test:tables:ui`, `npm run test:settings:ui` and read their output (UI QA scripts exit 0 even on failure).

*None of the `main` commands above were executed in this pass.*

## 3. Database and backup safety

- [ ] **Back up any existing restaurant database before upgrading.** Never experiment on production data; use a copied database for rehearsal.
- [ ] Verify startup applies migration `037_multi_device_readiness.sql` once (recorded in `schema_migrations`), leaves all integer IDs/records intact and creates one `local_device_identity` row.
- [ ] Confirm `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON` on the live DB.
- [ ] Rehearse backup creation, integrity validation, restore inside configured backup folder, corrupt-backup rejection and `*.pre-restore` cleanup on a disposable copy (`test:foundation`, `test:settings`).
- [ ] Confirm the configured `system.backupLocation` exists, is writable and is included in the restaurant's off-machine backup routine.
- [ ] Run `npm run test:platform` and `npm run test:production` against the exact release candidate.

## 4. First-run and security checks on the deployment PC

- [ ] Create owner account once (`SETUP_CLOSED` afterwards); store password securely; verify no demo accounts remain in the production DB (`--demo` / demo seeds must not be used).
- [ ] Verify users created with least-privilege roles; branch managers can manage only their own branch staff (PIN set/unlock and delivery/KDS IPC checks).
- [ ] Sign in with password and PIN; confirm lockout after 5 failures and manager unlock within the same branch.
- [ ] Confirm renderer sandbox: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; no SQLite/Node access in DevTools.
- [ ] If head-office cloud sync is used, confirm it is explicitly enabled, token stored via `safeStorage`, 20-table push specs unchanged and policies applied.

## 5. POS cash-flow smoke test (on disposable DB, then supervised live check)

- [ ] Create a product/category; complete a cash sale; verify integer cents in `pos_sales`, receipt number, barcode, tendered/change and audit entry.
- [ ] Reject tampered totals, negative prices, under-tendered cash and non-cash payments.
- [ ] Issue a partial sale refund and a full sale refund; verify `refunds.amount_cents`, branch attribution and `payment_status='refunded'`.
- [ ] Open a table order, add lines, send to kitchen, settle twice (second must fail), print bill, issue over-limit refund (must fail), issue valid refund; verify table status returns to `cleaning` and refund cents/branch are correct.
- [ ] Verify transaction rollback: rejected sale consumes no receipt/order number and writes no audit.
- [ ] Verify double checkout / repeated IPC with the same `idempotencyKey` returns the original receipt and creates one `pos_sales` row, one `bill_barcodes` row and one audit entry; changed contents with the same key show the conflict message.
- [ ] Verify restart recovery: with an unconfirmed pending checkout in localStorage, relaunch the app and use "Check payment / retry"; confirm one sale and the original receipt (or discard deliberately).
- [ ] Verify backup created after the smoke test restores cleanly on a disposal copy.

## 6. Printer and hardware verification (MUST be done physically at the restaurant)

*Not performed in this environment — no printer hardware was connected.*

- [ ] Connect 58 mm and/or 80 mm thermal printer; confirm Windows default printer and driver.
- [ ] Print a POS receipt at 58 mm (48 mm content) and 80 mm (72 mm content); check totals, tax, discount, rounding, receipt number, barcode/QR and no clipping.
- [ ] Test printer power-off / disconnect: confirm a user-visible error and no crash.
- [ ] Test reprint via barcode scan from `bill-archive`; confirm same receipt number/barcode.
- [ ] Test `tableOrders:printBill` and duplicate-print indicator (`bill_printed_at`).
- [ ] If KOT printing is later approved, test station routing and duplicate suppression.

## 7. Reporting and monitoring at launch

- [ ] Confirm signed-in Reports show zeros/empty states rather than demo figures when no orders exist (BUG-007).
- [ ] Note that live Reports currently source at most 6 recent table orders and exclude POS sales (RISK-002); do not use them for accounting until a reports service is added.
- [ ] Monitor `audit_logs`, `backup_history`, `sync_state.last_error` (if cloud sync enabled) and Windows Event Logs/application console for unhandled errors.
- [ ] Keep a known-good backup off the POS PC before each schema or app upgrade.

## 8. Rollback plan

1. Stop the app; copy current `restaurant_pos.db`, `-wal`, `-shm` and `sync-token.bin` to a safe location before any rollback/restore.
2. Restore the previous verified backup using the app's validated restore flow (or copy the pre-restore `.pre-restore` file back after stopping the app).
3. Reinstall the previously shipped portable build.
4. Verify owner login, one test sale and backup health before reopening service.

## 9. Sign-off

- [ ] Owner / manager has reviewed MISS-001, MISS-002, MISS-003 and RISK-001/002 decisions.
- [ ] `main`-branch build + full regression output attached.
- [ ] Physical printer smoke test recorded (date, paper width, printer model, screenshot/photo).
- [ ] Deployment sign-off: ____________________  Date: ____________
