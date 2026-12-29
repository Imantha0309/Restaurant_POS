# Current Architecture (Step 1 Audit Baseline)

This document records the architecture **as found before Step 1 changes**. It is the baseline for the multi-device preparation described in `TARGET_ARCHITECTURE.md` and `STEP_1_IMPLEMENTATION.md`. `docs/PROJECT_GUIDE.md` has the full channel-by-channel and table-by-table reference.

## 1. Audit method and baseline

- Inspected `electron/main/`, `electron/preload/`, `electron/ipc/`, `electron/services/`, `electron/database/`, `electron/shared/`, `src/`, `database/migrations/`, `database/seeds/`, `database/seeds-demo/`, `scripts/test/`, `tests/`, `server/` and `admin/`.
- `graphify` and `semble` are not installed in this environment, so code search used `Select-String` / `grep` as documented fallback.
- Baseline checks before editing:
  - `npx tsc -b`, `npm run electron:compile`, `npm run lint -- --deny-warnings` — passed.
  - `npm test` (Vitest) — 49 passed, 1 failed (`tests/access.test.ts > roleLabel`: expected `'mystery role'`, implementation returns `'Mystery Role'`).
  - Service suites: `test:foundation` 18/18, `test:products` 15/15, `test:sync` 12/12, `test:settings` 11/11, `test:access` 18/18, `test:rbac` 17/17, `test:phase3` 11/11, `test:demo-accounts` 3/3, `test:time` 6/6, `test:pos` 12/12, `test:inventory` 8/8, `test:tables` passed.
  - `test:staff` 8/9: case 4 expected `VALIDATION_ERROR` for branch `'Kandy Branch'`, which is a valid seeded branch (`BR3`).
  - `test:ipc` stalls silently in this headless environment; `test:tables:ui` and `test:settings:ui` always exit 0 and must be read manually.
- Both baseline failures were stale expectations, not product bugs; see `STEP_1_IMPLEMENTATION.md` for the exact fixes.

## 2. Process boundaries

```text
React renderer (sandboxed, contextIsolation, no Node/SQLite)
  │ window.electronAPI (contextBridge exposeInMainWorld)
  ▼
electron/preload/index.ts (explicit allowlist, ipcRenderer.invoke)
  │
  ▼
electron/ipc/index.ts + electron/ipc/tables-handlers.ts
  │ handleIpc / handleIpcAsync, argument validation, requirePermission
  ▼
electron/services/* ─► sqliteAdapter (DatabaseAdapter) ─► better-sqlite3 ─► SQLite
  │                 ─► local files (menu-images, backups, sync-token.bin)
  └─► sync-service scheduler ─HTTP─► server/ (Fastify + PostgreSQL, optional)
```

- Browser mode (`npm run dev`) has no `window.electronAPI`; `getElectronApi()` in `src/services/ipc.ts` returns `src/services/browserMock.ts`, which implements `ElectronApi` using `localStorage`.
- All IPC handlers return `{ ok: true, data }` or `{ ok: false, error, code? }`. `AppError(code, message)` is for user-visible errors; anything unexpected becomes `'Something went wrong. Please try again.'` with `INTERNAL_ERROR`.
- IPC arguments arrive as `unknown` and are validated in handlers and services. Permission checks run in the main process/services (`requirePermission`, `requireAnyPermission`, actor-scoped checks); renderer gating is cosmetic.
- Feature-flagged writes call `assertFeatureWritable()`, head-office policy writes call `assertPolicy()`, and mutations call `recordAudit()`.
- `BrowserWindow` uses `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.

## 3. Electron main, preload and IPC

### Main process (`electron/main/index.ts`)

- Sets app name `LankaServe RMS` before reading `app.getPath('userData')`.
- Chooses `restaurant_pos.db` or, in unpackaged dev with `--demo`, `restaurant_pos.demo.db`.
- Opens SQLite, runs migrations in filename order, then seeds (`includeDemo: !app.isPackaged`), and forces demo accounts only for `--demo`.
- Registers IPC handlers, starts the 15 s sync scheduler, installs the app menu, and creates the main `BrowserWindow`.
- Stops sync and closes the database on `before-quit`.

### Preload (`electron/preload/index.ts`)

- Exposes one namespaced `window.electronAPI` object with explicit allowlisted methods: `auth`, `devices`, `kitchen`, `operations`, `rbac`, `branches`, `features`, `settings`, `audit`, `backup`, `inventory`, `staff`, `customers`, `tables`, `pos`, `refunds`, `menu`, `policies`, `sync`, `printer`, `delivery`.
- Subscribes to `sync:applied` and exposes `sync.onApplied`.
- Types are mirrored in `src/types/electron-api.d.ts` and implemented by `src/services/browserMock.ts`.

### IPC (`electron/ipc/index.ts`, `tables-handlers.ts`)

- Most handlers delegate to `electron/services/*`.
- Exceptions found in the audit:
  - `printer:printReceipt` called `event.sender.print(...)` inline in the IPC layer.
  - `backupDirectory()` called `app.getPath('userData')` directly.
  - Delivery webhook/order handlers (`delivery:*`) read and write `sqliteAdapter` directly instead of calling a service.
- Adding or changing an IPC method touches service, IPC handler, preload, `src/types/electron-api.d.ts` and `browserMock.ts`.

## 4. React renderer

- `src/features/shell/` owns `HashRouter` routing (`navigation.ts`, `AppShell.tsx`, `SessionGate`). Without a signed-in session the shell runs in demo mode with all features on and `DEMO_PERMISSIONS`.
- Persisted screens: auth, employees/roles, settings, features/policies, tables/floor/reservations/orders, POS sales/refunds, products/menu, inventory, staff directory, customers, kitchen board, audit, backups, sync status, device pairing.
- Demo/partial surfaces: dashboard analytics and charts, reports fallback data, orders list mix, delivery placeholder, unrouted `AttendancePage.tsx`, hidden `implemented: false` nav entries.
- No React file accesses SQLite or Node. Direct `window.electronAPI` references before Step 1 existed in only two feature files:
  - `src/features/pos/components/PrintReceiptDialog.tsx` (`window.electronAPI?.printer`).
  - `src/features/tables/TablesPage.tsx` (`!window.electronAPI` demo detection).
  - Plus `src/services/ipc.ts` (intentional central bridge) and a comment in `browserMock.ts`.
- Shared billing math lives in `electron/shared/billing.ts` and is imported by the renderer; SQLite stores all money as integer cents and `electron/services/money.ts` converts at the IPC boundary.

## 5. Database, migrations and seeds

- `electron/database/index.ts` opens SQLite with `journal_mode = WAL`, `synchronous = FULL`, `foreign_keys = ON`.
- `runMigrations()` applies `database/migrations/*.sql` in filename order and records each filename in `schema_migrations`; `runSeeds()` applies `database/seeds/*.sql` (15 files) and optionally `database/seeds-demo/*.sql` (3 files), recording in `seed_history`. Demo seeds are skipped if real business data exists.
- 36 migrations before Step 1 (`002`–`036`), 49 tables total. Editing an already-applied migration/seed has no effect on an existing database; always add a new file.
- `database/schema/` is reference only.
- UID audit before Step 1:
  - Migration `010_add_uid.sql` added `uid`, unique index and insert trigger to 18 tables (`pos_sales`, `pos_sale_lines`, `table_orders`, `order_lines`, `bill_splits`, `bill_split_lines`, `table_merges`, `table_merge_members`, `reservations`, `customers`, `table_activity`, `audit_logs`, `zones`, `dining_tables`, `waiter_sections`, `users`, `product_categories`, `products`).
  - Migration `017_inventory_items.sql` added inline `uid` for `inventory_items`.
  - Inline `uid` also exists on `positions`, `staff`, `staff_availability`, `branches`, and `branch_product_state.uid` is its primary key.
  - Migration `019_sync_outbox_triggers.sql` installed 60 cloud sync triggers (insert/update/delete for the 20 push tables).
  - Ten business tables had **no** global UID: `devices`, `refunds`, `delivery_webhook_events`, `employees`, `employee_attendance`, `product_variants`, `product_option_groups`, `product_option_choices`, `product_recipes`, `bill_barcodes`.
  - There is no standalone `payments` table (payment fields live on `pos_sales`/`table_orders`; `refunds` stores reversals) and no `inventory_movements` ledger (inventory is mutable `inventory_items.stock_qty`).

## 6. Business services and coupling

`electron/services/` contains 32 TypeScript files before Step 1. Genuine Electron coupling was confined to **two** services:

| Service | Electron dependency before Step 1 | Purpose |
| --- | --- | --- |
| `products-service.ts` | `app.getPath('userData')` in `imagesDirectory()` | Offline menu image folder; fallback `LANKASERVE_MENU_IMAGES` or `os.tmpdir()/lankaserve-menu-images` |
| `sync-service.ts` | `app.getPath`, `safeStorage`, `BrowserWindow.getAllWindows()` | `sync-token.bin` path/encryption; `sync:applied` renderer notification |

Other coupling/inconsistencies found:

- `backup-service.ts` imported the concrete database singleton (`openDatabase`, `closeDatabase`, `getDatabase`, `getDatabasePath`, `runMigrations`, `runSeeds`) and `better-sqlite3` directly for backup validation.
- `database-adapter.ts` already provided a small `DatabaseAdapter` interface (`execute`, `query`, `queryOne`, `transaction`, `close`), but its implementation calls the database singleton directly.
- `sync-service.ts` is the only service using `fetch` for head-office HTTP; `menu-image-service.ts` uses DNS/HTTP for Openverse image lookups.
- Node core imports (`crypto`, `fs`, `path`, `os`, `dns/promises`) are common and acceptable in the main process; they are not Electron APIs.
- No circular service dependencies were found in the main process; `sync-service` imports `products-service` for image reference conversion, and services share `database-adapter`, `audit-service`, `rbac-service`, `error-handling`.

## 7. Auth, RBAC, features and sync

- Auth (`auth-service.ts`): scrypt password/pin hashes with per-value salts; 4 h password sessions, 12 h PIN sessions; 4–6 digit PINs; 5 failures/5 min lockout; session tokens stored SHA-256 hashed; owner setup, user lifecycle and actor context.
- RBAC (`rbac-service.ts`, `branch-service.ts`): 11 canonical roles (`owner`, `branch_manager`, `cashier`, `captain`, `waiter`, `kitchen_staff`, `bartender`, `storekeeper`, `accountant`, `delivery_rider`, `system_admin`), 66 permissions, 227 role-permission rows, 30 feature definitions, 9 presets; custom roles use `custom_` prefix; built-in roles immutable; branch-scoped users cannot manage `head_office` users.
- Features/policies (`feature-service.ts`, `policy-service.ts`, `settings-service.ts`): CORE features cannot be disabled; 7 head-office policy keys; disconnected branches treat all enabled policies as enabled; `assertPolicy()` throws `POLICY_DISABLED`.
- Cloud sync (`sync-service.ts`): 20 allowed push tables, outbox triggers from writes, 500 rows / 4 MB push batches, 15 s scheduler, exponential backoff up to 5 min, pull 200 rows/page up to 500 pages, `batchId` idempotency, `sync_state.applying = 1` pull guard, `safeStorage` encrypted token (plain fallback with mode `0600`), `sync:applied` renderer event. Server/admin code is under `server/` and `admin/` (Fastify 5 + PostgreSQL); not auto-deployed.
- Device pairing (`device-service.ts`): 8-digit one-time hashed pairing codes with 15 min expiry and active/pending/revoked lifecycle.

## 8. Functionality that must not break

Any Step 1 refactor must preserve:

1. POS login, owner creation, PIN login, role/permission enforcement and branch scoping.
2. Billing calculations, receipts, barcodes, numbering (`BR1-TERM-01-000001`, `BILL-YYYYMMDD-...`), refunds and terminal printing.
3. Tables, zones, reservations, orders, splits, merges, kitchen/KDS status transitions.
4. Menu categories/products, auto codes, Openverse image picker, offline local images and head-office menu policies.
5. Inventory, staff, customers, settings, features, audit, delivery webhook verification (`UBER_EATS_WEBHOOK_SECRET` fail-closed).
6. Backups, restore validation and pre-restore copy behavior.
7. Cloud sync token format, outbox triggers, 20-table payload specs, batch/pagination limits and admin behavior.
8. Demo/browser mock behavior and all existing IPC response/error codes.

## 9. Test infrastructure

- Service tests in `scripts/test/*.cjs` run through `scripts/test/run-*-test.cjs` wrappers that set `ELECTRON_RUN_AS_NODE=1` and execute the compiled `dist-electron/` under Electron's Node so `better-sqlite3` matches the app's ABI. The wrapper runs `npm run electron:compile` first.
- Tests create isolated temp databases; `test:foundation` and `test:phase3` exercise UIDs, backups/restore, policies, cloud sync protocol and admin auth.
- Vitest (`tests/*.test.ts`, `npm test`) covers pure renderer/shared logic (`access`, `billing`, `kds-model`, `table-status`).
- UI QA scripts (`test:tables:ui`, `test:settings:ui`) require an interactive desktop and exit 0 even on failure; `test:ipc` uses a hidden Electron window and stalls headlessly.
