# LankaServe RMS — Complete Project Guide

> Single-file orientation for engineers and AI agents working in this repository.
> Last verified against the source tree on 2026-12-29.

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Repository Map](#2-repository-map)
3. [Tech Stack, Setup and Commands](#3-tech-stack-setup-and-commands)
4. [Architecture and Data Flow](#4-architecture-and-data-flow)
5. [IPC API Surface](#5-ipc-api-surface)
6. [Backend Services](#6-backend-services)
7. [Database](#7-database)
8. [Seed Data](#8-seed-data)
9. [Authentication, Users and RBAC](#9-authentication-users-and-rbac)
10. [Feature Flags, Presets and Policies](#10-feature-flags-presets-and-policies)
11. [Frontend Shell and State](#11-frontend-shell-and-state)
12. [UI System and Per-Screen Walkthrough](#12-ui-system-and-per-screen-walkthrough)
13. [Cross-Cutting Feature Behavior](#13-cross-cutting-feature-behavior)
14. [Demo Mode, Browser Mock and Current Limitations](#14-demo-mode-browser-mock-and-current-limitations)
15. [Testing and Verification](#15-testing-and-verification)
16. [Repository Rules and Change Checklists](#16-repository-rules-and-change-checklists)
17. [Cloud Sync Server and Head-Office Admin](#17-cloud-sync-server-and-head-office-admin)
18. [Glossary, Existing Docs and Agent Quick Index](#18-glossary-existing-docs-and-agent-quick-index)

---

## 1. Project Overview

**LankaServe RMS** is an offline-first restaurant management and point-of-sale desktop application for Sri Lankan restaurants. It is built with React 19 + Vite in a sandboxed Electron renderer, Electron main-process IPC, and a local SQLite database via `better-sqlite3`. A separate Fastify/PostgreSQL cloud service provides optional branch sync and a head-office admin console (`admin/`).

Core goals:

- **The till must work without internet.** Every screen, sale, sign-in and table operation uses local SQLite first; cloud sync happens in the background and never blocks the user.
- **Correct money handling.** SQLite stores integer cents; IPC and UI use rupees. One shared billing engine computes subtotal → service charge → tax → discount → cash rounding.
- **Local control with head-office governance.** The desktop app owns branch data locally; when connected to a sync server, head-office menu, settings, policies and feature flags are pulled in and enforced offline.
- **Sri Lankan restaurant operations.** LKR currency, LKR billing presets, local menu items, Openverse image search, table/floor management, KDS tickets, inventory, staff, customers, reservations, refunds and reports.
- **Role-based access.** Eleven built-in roles plus custom roles, permission checks in the Electron main process, per-branch scoping, feature flags and head-office policies.

### Current implementation reality

Do not assume every navigation item is fully persisted. The current split is:

| Area | Status |
| --- | --- |
| Auth, users, roles/RBAC, devices, branches | Persisted in SQLite via IPC |
| Settings, feature flags, presets, policies | Persisted in SQLite; optionally synced from head office |
| Tables, zones, reservations, table orders, bill splits/merges, table activity | Persisted in SQLite via IPC |
| POS sales, sale lines, receipts, barcodes, refunds | Persisted in SQLite via IPC |
| Menu categories/products/menu-item images, options, variants, recipes | Persisted in SQLite via IPC; no product sync UI beyond local/cloud server flow |
| Inventory, staff directory, customers, kitchen board | Persisted in SQLite via IPC |
| Audit log, backups, sync connection/outbox, delivery webhook events | Persisted in SQLite |
| Dashboard analytics, top items, payment charts, recent transactions | Mix of live operations snapshot and demo state/data |
| Orders list | Combines live POS sales and table orders |
| Reports | Business reports derive from the table-orders snapshot and fall back to demo data when empty; shift-level view is a placeholder for users without branch/all report permission |
| Products screen | DB-backed catalog with full add/edit/archive/sold-out/image-picker flows |
| Delivery Orders screen | Placeholder (`DeliveryOrdersDashboard` says coming soon), gated but not in main navigation |
| Attendance | `AttendancePage.tsx` exists but is not routed or linked in navigation |
| Cloud sync server and admin console | Implemented under `server/` and `admin/`; not automatically deployed |

---

## 2. Repository Map

```text
Restaurant_POS/
├─ src/                         React renderer (sandboxed, no Node access)
│  ├─ App.tsx                   Renders <SessionGate />
│  ├─ main.tsx                  React root
│  ├─ index.css / App.css       Design tokens, themes and global styles
│  ├─ assets/food/              Bundled demo food images + CREDITS.md
│  ├─ components/               Shared components (PinPad, etc.)
│  ├─ features/                 Feature screens, dialogs, hooks and styles
│  │  ├─ auth/                  SessionGate, LoginPage, access profiles
│  │  ├─ shell/                 AppShell, sidebar/top nav, navigation map, settings hooks
│  │  ├─ dashboard/             Dashboard and demo dashboard data
│  │  ├─ pos/                   POS screen, checkout, receipts, QR/barcode, demo menu data
│  │  ├─ tables/                Floor plan, table details, reservations, waiter sheet
│  │  ├─ products/              Products/menu screen, add dialog, image picker
│  │  ├─ orders/                Orders list, details, summaries
│  │  ├─ kitchen/               Kitchen display screen and KDS model
│  │  ├─ inventory/             Inventory screen
│  │  ├─ staff/                 Staff, positions and availability screen
│  │  ├─ customers/             Customer list/detail/add modal
│  │  ├─ employees/             User/employee administration
│  │  ├─ roles/                 Role and permission administration
│  │  ├─ settings/              Settings, features, users, devices, backups, audit, sync
│  │  ├─ reports/               Reports screen
│  │  ├─ delivery/              Delivery orders placeholder
│  │  └─ attendance/            Unrouted attendance page
│  ├─ hooks/                    useAuth, useFeatureFlags, usePolicies, useIdleLock
│  ├─ services/                 ipc.ts helpers, browserMock.ts fallback API
│  ├─ theme/                    Theme preference helpers
│  ├─ types/electron-api.d.ts   Renderer-facing Electron API and record types
│  └─ utils/                    Shared renderer utilities
├─ electron/                    Electron main and preload (TypeScript → dist-electron/)
│  ├─ main/index.ts             App lifecycle, BrowserWindow, DB open, --demo flag
│  ├─ preload/index.ts          contextBridge API → window.electronAPI
│  ├─ shared/billing.ts         Shared pricing engine (no Node imports)
│  ├─ database/index.ts         SQLite open/pragmas/migrations/seeds
│  ├─ ipc/index.ts              Main IPC handlers
│  ├─ ipc/tables-handlers.ts    Tables/reservations/table-order IPC handlers
│  └─ services/                 All domain services (see section 6)
├─ database/
│  ├─ migrations/               35 SQL migrations (schema source of truth)
│  ├─ seeds/                    15 production seed files
│  ├─ seeds-demo/               3 demo-only seed files
│  └─ (database/schema/ does not exist; migrations are authoritative)
├─ admin/                       Standalone React + Vite head-office admin console
│  └─ src/pages/                Branches, Menu, Settings, Policies, Staff, Reports
├─ server/                      Fastify 5 + PostgreSQL sync/head-office API
│  ├─ src/routes/               health, sync, admin routes
│  ├─ src/auth.ts, admin-auth.ts, policies.ts, sync-payloads.ts
│  ├─ migrations/               001_sync_schema.sql, 002_phase3_admin.sql
│  └─ scripts/                  branch/owner/revoke CLI scripts
├─ scripts/
│  ├─ test/                     Electron/Node service tests and UI QA scripts
│  ├─ demo/                     Demo account helper scripts
│  └─ build/                    Electron build prep script
├─ tests/                       Vitest unit tests (billing, access, KDS model, table status)
├─ docs/                        Existing architecture/security/database/offline-sync docs
├─ config/env.example           Environment template (UBER_EATS_WEBHOOK_SECRET, etc.)
├─ package.json                 Root commands and dependencies
├─ electron-builder.json        Windows portable packaging config
├─ tsconfig*.json, vite.config.ts, vitest.config.ts, .oxlintrc.json
├─ CLAUDE.md, RULES.md, README.md
```

Important source-of-truth rules:

- **Database schema:** `database/migrations/` only. Do not look for `database/schema/`.
- **Production seed content:** `database/seeds/`.
- **Demo-only content:** `database/seeds-demo/` and renderer demo data (`src/features/*/data/*`, e.g. `src/features/pos/data/sampleData.ts`). Never package demo seed data into real installs.
- **IPC contract:** the service implementation plus `electron/ipc/`, `electron/preload/index.ts`, `src/types/electron-api.d.ts`, and `src/services/browserMock.ts`.

---

## 3. Tech Stack, Setup and Commands

### Runtime and dependencies

- **Node.js:** `>= 22.18`
- **Renderer:** React 19, React DOM, React Router DOM 7 (`HashRouter`), Vite 8, TypeScript 7, `lucide-react` icons, `@fontsource/inter`.
- **Desktop:** Electron 45, `better-sqlite3` 13, `electron-builder` (Windows portable x64).
- **Quality:** oxlint, Vitest 5.
- **Server:** Fastify 5, `pg` (PostgreSQL), `tsx`; Node >= 22.18.
- **Admin:** React 19 + Vite, served by the server under `/admin/`.

### Root commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Renderer only in a browser (`localhost:5173`), backed by `browserMock` instead of Electron |
| `npm run electron:compile` | Type-check main/preload and emit CommonJS to `dist-electron/` |
| `npm run electron:dev` | Compile Electron + start Vite + launch Electron |
| `npm run dev:demo` | Same as electron:dev, passing `--demo` (demo DB + demo seeds/accounts) |
| `npm run build` | `tsc -b && vite build` (renderer type-check + build). Run from `main` only when producing a build |
| `npm run electron:build` | Renderer build + Electron compile |
| `npm run electron:package` | Build + package Windows portable x64 |
| `npm run lint` | oxlint; use `npm run lint -- --deny-warnings` before calling work done |
| `npm test` | Vitest unit tests |
| `npm run test:foundation` | Auth, RBAC, features, settings, audit, backup service tests |
| `npm run test:tables` | Tables, reservations, table orders, bill splits/merges |
| `npm run test:tables:lines` | Table order line tests |
| `npm run test:pos` | POS sales service tests |
| `npm run test:inventory` | Inventory service tests |
| `npm run test:staff` | Staff service tests |
| `npm run test:sync` | Sync service tests |
| `npm run test:settings` | Settings service tests |
| `npm run test:access` | Access/branch/user-role tests |
| `npm run test:products` | Product/menu service tests (currently 15 cases) |
| `npm run test:rbac` | RBAC service tests |
| `npm run test:phase3` | Phase 3 menu/policy tests |
| `npm run test:demo-accounts` | Demo account seeding tests |
| `npm run test:time` | Time-format unit script |
| `npm run test:ipc` | End-to-end IPC through a hidden sandboxed window (`electron scripts/test/ipc-smoke.cjs`) |
| `npm run test:tables:ui` | UI QA for tables screen (exits 0 even on failure — read output) |
| `npm run test:settings:ui` | UI QA for settings screen (exits 0 even on failure — read output) |
| `npm run demo:accounts` | Explicitly seed demo accounts (uses compiled Electron Node) |
| `npm run admin:install` / `admin:dev` / `admin:build` | Admin console install, dev server on port 5174, production build |
| `npm run preview` | Vite preview of the renderer build |

Notes:

- Service tests run under Electron's Node (`ELECTRON_RUN_AS_NODE=1` set by `run-*-test.cjs` wrappers) so the `better-sqlite3` binary matches Electron's ABI.
- There is no test-name filter framework; to run one case, comment out other `test(...)` blocks in the relevant script.
- Tests generally create a temp database, run migrations, optionally seeds, and clean up.

### Server commands (from `server/`)

| Command | Purpose |
| --- | --- |
| `npm run dev` | `tsx watch src/index.ts` |
| `npm run build` / `npm start` | Compile and run server |
| `npm run migrate` | Apply Postgres migrations |
| `npm run branch:create -- BR1 "Main Branch"` | Create a branch and print a one-time connect code (24h) |
| `npm run branch:revoke-token -- "<TOKEN>"` | Revoke a branch sync token |
| `npm run owner:create -- owner "<password>" "Owner Name"` | Create the first admin-console owner account |
| `npm test` | Server tests |

Server environment: `DATABASE_URL` is required; `PORT` defaults to `3000`, `HOST` to `0.0.0.0`; admin static files come from `admin/dist` or `ADMIN_DIST`. Requires PostgreSQL and `server/migrations/`.

---

## 4. Architecture and Data Flow

### Process boundaries

```text
React renderer (sandboxed, no Node/SQLite)
   │  window.electronAPI (contextBridge)
   ▼
electron/preload/index.ts
   │  ipcRenderer.invoke(channel, ...args)
   ▼
electron/ipc/index.ts + tables-handlers.ts
   │  handleIpc / handleIpcAsync, argument validation, requirePermission
   ▼
electron/services/*  ──►  sqliteAdapter / DatabaseAdapter  ──►  better-sqlite3
   │
   ├─► audit_logs, sync_outbox (via triggers), local files (images, backups)
   └─► scheduler / sync-service ──HTTP──► server/ (Fastify + Postgres)
```

- The renderer is always sandboxed and never accesses Node, filesystem or SQLite.
- In a plain browser (`npm run dev`), `window.electronAPI` is absent and `getElectronApi()` returns `src/services/browserMock.ts`, which implements the same `ElectronApi` type and persists state in localStorage.
- All screens obtain the API through `src/services/ipc.ts`:
  - `getElectronApi()` returns `window.electronAPI ?? browserMock`.
  - `unwrap(result)` turns `{ ok: true, data }` into `data` or throws `new Error(result.error)`.
  - `usingBrowserMock()` detects browser mode.

### IPC response and error conventions

- Every IPC handler is wrapped by `handleIpc` or `handleIpcAsync`.
- Return shape: `{ ok: true, data: T }` or `{ ok: false, error: string, code?: string }`.
- Services throw `AppError(code, message)` for user-visible failures; unexpected errors are converted to a generic internal error so implementation details do not leak.
- IPC arguments arrive as `unknown`; handlers validate types/shapes before passing values to services. Services also validate domain input.
- Permission enforcement is in the main process (`requirePermission(token, '...')`, `requireAnyPermission(...)`, or service-level actor checks). Renderer permission/feature checks are cosmetic UI gating only.
- Mutating services call `recordAudit(...)`; feature-flagged writes call `assertFeatureWritable(featureKey)`; head-office policies call `assertPolicy(policyKey)`.

### Main-process startup

`electron/main/index.ts`:

1. Sets app name `LankaServe RMS`.
2. Determines database file under Electron `userData`:
   - normal: `restaurant_pos.db`
   - `--demo`: `restaurant_pos.demo.db`
3. Opens SQLite, runs migrations, then seeds.
4. Creates the BrowserWindow and loads Vite dev server or built renderer; registers IPC handlers.
5. Demo mode (`--demo`, only meaningful in unpackaged dev) also seeds demo accounts with `seedDemoAccounts({ force: true })`.

`electron/database/index.ts`:

- Opens the database with `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON`.
- Applies migrations in filename order and records each filename in `schema_migrations`; already-applied filenames are skipped.
- Applies production seeds in filename order, recording in `seed_history`; uses `INSERT OR IGNORE` semantics.
- Applies demo seeds only when `includeDemo: !app.isPackaged`, and skips demo table/customer data if production data already exists (for example, checks if `customers` already has rows). Demo SQL is never packaged into real installs.
- Editing an already-applied migration or seed has no effect on existing databases. Always add a new migration/seed file to change schema or data.

### Domain modeling conventions

- **Money:** SQLite `*_cents` integer columns; `electron/services/money.ts` has `toCents`/`toRupees`. The IPC boundary exposes rupees. The renderer imports `electron/shared/billing.ts` for display calculations.
- **Billing order:** `subtotal → service charge → tax → discount → cash rounding`. Service charge and tax each apply to subtotal; discount is capped at subtotal + service + tax; cash rounding works on whole rupees (100 cents). Modes: `none`, `up`, `down`, `nearest`.
- **Rates:** read from settings (`billing.serviceChargeEnabled`, `billing.serviceChargeRate`, `billing.taxEnabled`, `billing.taxRate`, `billing.cashRounding`), never hardcoded in screens.
- **Backend recomputation:** POS sale and table order operations validate product/price/line inputs in the service and recompute totals; the client cannot dictate totals unchecked.
- **Document numbers:** `counters` table + `numbering.ts` produce `BR1-TERM-01-000001` style order/receipt numbers (branch code + terminal id + zero-padded counter), avoiding same-millisecond collisions. POS barcodes use `BILL-YYYYMMDD-...`.
- **Time:** SQLite `datetime('now')` stores UTC without a timezone marker; renderer parsing must append `Z`. UI displays according to `localization.timezone` / formatting helpers.
- **Soft deletion:** categories, products, zones, roles, users, inventory and similar use archive/active flags rather than destructive deletes where history matters.
- **Sync identity:** synced tables have `uid` (hex text), and sync outbox entries reference `(table_name, row_uid, op)`.

### Offline-first sync architecture

1. Local writes happen first in SQLite. Triggers on sync-tracked tables insert into `sync_outbox` (`seq`, `table_name`, `row_uid`, `op`, `created_at`).
2. Branch connects in Settings by entering server URL + one-time connect code. `sync-service` exchanges the code via `POST /v1/branches/connect`, stores branch metadata and an encrypted/hashed token, and pulls head-office state.
3. Background sync scheduler runs every 15 seconds (plus `scheduleSyncSoon()` after local mutations), pushes pending outbox rows in batches (max 500 rows / 4 MB), then pulls server changes with a cursor.
4. Push batches use a `batchId`; repeated delivery is idempotent and acknowledged rows are removed from the outbox prefix. Backoff is exponential up to 5 minutes.
5. Pull pages are capped (200 rows per page, max 500 pages per cycle). Applying pull sets `sync_state.applying = 1`, replaces policies/features/menu/settings from pull payloads, applies changes locally, and advances the cursor. Server enforces policy restrictions during push (e.g., local menu creation only if `menu.addLocalItems`).
6. `sync:applied` is an event sent main → renderer via `webContents.send`; preload listens and `sync.onApplied` lets screens refresh.
7. Sync status is exposed through `sync:status`/`checkConnection`; screens never block on it.

### Security model

- Renderer sandboxing and context isolation; only the explicit preload API is exposed.
- Passwords and PINs use Node `scrypt` hashes with per-value salts; tokens are random and stored SHA-256 hashed.
- Sessions: password login session lasts 4 hours; PIN session lasts 12 hours. Login failures lock after 5 failed attempts for 5 minutes (keyed per username/PIN user in `login_attempts`).
- Device pairing: 8-digit one-time code, hashed, 15-minute expiry.
- Backup restore only accepts files inside the configured backup directory, validates SQLite integrity and migrations before replacing live DB, keeps pre-restore copy.
- Head-office sync: branch identity comes from bearer token server-side; policy checks happen on both sides.
- Delivery webhook verification for Uber Eats fails closed if `UBER_EATS_WEBHOOK_SECRET` is missing; signature uses HMAC-SHA256 over timestamp/order/event fields with timing-safe comparison.

---

## 5. IPC API Surface

`electron/preload/index.ts` exposes `window.electronAPI`. Types are declared in `src/types/electron-api.d.ts`, and `src/services/browserMock.ts` implements the same shape for browser mode.

Top-level namespaces: `auth`, `devices`, `kitchen`, `operations`, `rbac`, `branches`, `features`, `settings`, `audit`, `backup`, `inventory`, `staff`, `customers`, `tables` (including `reservations` and `orders`), `pos`, `refunds`, `menu`, `policies`, `sync`, `printer`, `delivery`. `sync.onApplied` is a subscription to the main-process `sync:applied` event, not an invoke channel.

### Complete `ipcMain.handle` channel map

| Namespace | Channels |
| --- | --- |
| Auth | `auth:hashPolicy`, `auth:setupOwner`, `auth:login`, `auth:logout`, `auth:session`, `auth:listUsers`, `auth:createUser`, `auth:updateUser`, `auth:resetPassword`, `auth:setUserActive`, `auth:listPinUsers`, `auth:loginPin`, `auth:setPin`, `auth:changePin`, `auth:unlockUser` |
| Devices | `devices:createPairingCode`, `devices:pair`, `devices:list`, `devices:revoke` |
| Kitchen | `kitchen:board`, `kitchen:advance` |
| Operations | `operations:snapshot` |
| RBAC | `rbac:listRoles`, `rbac:listRolesDetailed`, `rbac:getRole`, `rbac:createRole`, `rbac:updateRole`, `rbac:deleteRole`, `rbac:duplicateRole`, `rbac:setRoleActive`, `rbac:listUsersForRole`, `rbac:permissionCatalog`, `rbac:assignableRoles`, `rbac:listPermissions`, `rbac:assignRole` |
| Branches | `branches:list`, `branches:create`, `branches:update`, `branches:setActive` |
| Features | `features:list`, `features:listPresets`, `features:set`, `features:applyPreset` |
| Settings | `settings:get`, `settings:update` |
| Audit | `audit:list` |
| Backup | `backup:create`, `backup:list`, `backup:restore` |
| Inventory | `inventory:list`, `inventory:preview`, `inventory:create`, `inventory:update`, `inventory:remove` |
| Staff | `staff:positions`, `staff:positions:preview`, `staff:position:create`, `staff:position:update`, `staff:position:remove`, `staff:list`, `staff:preview`, `staff:create`, `staff:update`, `staff:remove`, `staff:branches`, `staff:ensureBranches`, `staff:availability:list`, `staff:availability:preview`, `staff:availability:create`, `staff:availability:update`, `staff:availability:remove` |
| POS sales | `pos:createSale`, `pos:listSales`, `pos:getSale` |
| Refunds | `refunds:create`, `refunds:list` |
| Menu/products | `menu:categories`, `menu:products`, `menu:createCategory`, `menu:updateCategory`, `menu:archiveCategory`, `menu:createProduct`, `menu:updateProduct`, `menu:archiveProduct`, `menu:setSoldOut`, `menu:setPriceOverride`, `menu:searchImages`, `menu:fetchImage` |
| Policies | `policies:list` |
| Sync | `sync:status`, `sync:now`, `sync:connect`, `sync:disconnect`, `sync:enable`, `sync:disable`, `sync:checkConnection` |
| Customers | `customers:create`, `customers:list`, `customers:get`, `customers:update`, `customers:remove` |
| Printer | `printer:printReceipt` |
| Tables/zones | `tables:list`, `tables:preview`, `tables:summary`, `tables:create`, `tables:update`, `tables:delete`, `tables:setStatus`, `tables:saveLayout`, `tables:createZone`, `tables:updateZone`, `tables:deleteZone`, `tables:archiveZone`, `tables:assignWaiter`, `tables:assignZoneWaiter`, `tables:setGuests`, `tables:seatGuests`, `tables:transfer`, `tables:merge`, `tables:splitBill`, `tables:unmerge` |
| Reservations | `reservations:list`, `reservations:create`, `reservations:update`, `reservations:assign`, `reservations:checkIn`, `reservations:seat`, `reservations:complete`, `reservations:cancel` |
| Table orders | `tableOrders:open`, `tableOrders:advance`, `tableOrders:reopen`, `tableOrders:addLine`, `tableOrders:updateLine`, `tableOrders:removeLine`, `tableOrders:sendToKitchen`, `tableOrders:sendFromPos`, `tableOrders:setLineStatus`, `tableOrders:cancelLine`, `tableOrders:setNote`, `tableOrders:settle`, `tableOrders:printBill`, `tableOrders:requestBill` |
| Delivery / KDS | `delivery:selectPlatform`, `delivery:receiveOrder`, `delivery:acceptOrder`, `delivery:rejectOrder`, `delivery:getIncomingOrders`, `delivery:getOrdersByPlatform`, `delivery:updateStatus`, `delivery:webhook:ubereats`, `kds:sendOrder` |

Notes:

- `delivery:webhook:ubereats` is registered in main IPC but is not exposed as a method on the preload `delivery` namespace (it is a webhook/integration handler). Check preload before calling a channel from renderer code.
- `sync:applied` is sent from main and subscribed via `sync.onApplied(callback)`.
- Some invoke channels are intentionally unauthenticated or optionally authenticated:
  - Unauthenticated: `auth:hashPolicy`, `auth:setupOwner`, `auth:login`, `auth:listPinUsers`, `auth:loginPin`, `auth:unlockUser`, `devices:pair`, `printer:printReceipt`, `inventory:preview`, `staff:*:preview` (`staff:preview`, `staff:positions:preview`, `staff:availability:preview`), `tables:preview`, `tables:summary`, `sync:status`, `sync:checkConnection`.
  - Optional token: `menu:categories`, `menu:products`, `policies:list` (if token provided it is checked; empty token permits preview/public read, used by demo/kiosk-like flows).
  - `refunds:*` handlers validate the token and the refund service enforces `refunds.issue` / `refunds.view`.
  - `kds:sendOrder` allows either `kitchen.view` or `tables.operate`.

### Representative IPC permissions

| Area / channel | Required permission |
| --- | --- |
| `auth:listUsers`, `auth:createUser`, `auth:updateUser`, `auth:resetPassword`, `auth:setUserActive` | `users.view` / `users.manage` |
| `auth:setPin`, `auth:session`, `auth:changePin` | `users.manage` / authenticated session |
| `devices:*` (create/list/revoke) | `devices.manage` |
| `kitchen:board`, `kitchen:advance` | `kitchen.view` (+ service checks) |
| `operations:snapshot` | `operations.view` |
| `rbac:*` | `app.access` plus `roles.view`/`roles.manage`/`users.manage` as applicable; role mutations enforce hierarchy in `rbac-service` |
| `branches:list` | `app.access` (scoped by actor) |
| `branches:create/update/setActive` | service-level branch permission checks |
| `features:list`, `features:listPresets` | `app.access` |
| `features:set`, `features:applyPreset` | `features.manage` |
| `settings:get` | `settings.view` |
| `settings:update` | `settings.manage` |
| `audit:list` | `audit.view` (branch-filtered) |
| `backup:create`, `backup:list` | `backup.create` |
| `backup:restore` | `backup.restore` |
| `inventory:list` | `inventory.view`; create/update/remove: `inventory.manage` |
| `staff:list`, `staff:positions`, `staff:availability:list`, `staff:branches` | `staff.view`; mutations: `staff.manage` |
| `pos:createSale`, `pos:listSales`, `pos:getSale` | `pos.access` (services validate branch/features) |
| `menu:categories/products` | `menu.view` when token supplied |
| `menu:create/update/archiveCategory`, `menu:create/update/archiveProduct`, `menu:setPriceOverride`, `menu:searchImages`, `menu:fetchImage` | `menu.manage` |
| `menu:setSoldOut` | `menu.markSoldOut` |
| `sync:connect/now/disconnect/enable/disable` | `settings.manage` |
| `customers:list/get` | `customers.view`; create/update/remove: `customers.manage` |
| `tables:list` | `tables.view` |
| `tables:create/update/delete/setStatus/saveLayout`, zone CRUD, merge/unmerge, splitBill | `tables.manage` |
| `tables:assignWaiter`, `tables:assignZoneWaiter` | `tables.assign_waiter` |
| `tables:setGuests`, `tables:seatGuests`, `tables:transfer` | `tables.operate` |
| `tableOrders:open/addLine/updateLine/removeLine/sendToKitchen/sendFromPos/setNote/cancelLine` | `tables.operate` |
| `tableOrders:advance` (completed/settle), `tableOrders:settle` | `payments.take` |
| `tableOrders:reopen` | `billing.reopen` |
| `tableOrders:setLineStatus` | `kitchen.updateStatus` (served transition uses `tables.operate`) |
| `tableOrders:printBill` | `billing.print` |
| `reservations:list` | `tables.view`; mutations: `reservations.manage` |
| `delivery:receiveOrder/acceptOrder/rejectOrder/updateStatus` | `delivery_platforms.manage` |
| `delivery:getIncomingOrders/getOrdersByPlatform` | `delivery_platforms.view` |

All table/reservation/table-order routes write through `assertFeatureWritable('tables')`.

### Adding or changing an IPC method

A change touches all of these:

1. Domain service in `electron/services/`.
2. Handler in `electron/ipc/index.ts` or `electron/ipc/tables-handlers.ts` using `handleIpc`/`handleIpcAsync`, `unknown` arg validation, and `requirePermission`.
3. Method in `electron/preload/index.ts`.
4. Type signature in `src/types/electron-api.d.ts` (plus any record types).
5. Browser mock implementation in `src/services/browserMock.ts` (must satisfy `ElectronApi`).
6. Renderer usage via `getElectronApi()` and `unwrap()`.

---

## 6. Backend Services

All services live in `electron/services/` and access SQLite via `database-adapter.ts` (`sqliteAdapter`, backed by `better-sqlite3`). Key modules:

| Service | Responsibility |
| --- | --- |
| `database-adapter.ts` | Thin query/execute wrapper around the open better-sqlite3 database |
| `error-handling.ts` | `AppError`, `handleIpc`, `handleIpcAsync` result/error normalization |
| `money.ts` | `toCents` / `toRupees` conversions |
| `billing-service.ts` | Wraps shared billing engine with settings; validates totals for POS/table orders |
| `numbering.ts`, `counters-service.ts` | Document number generation (`BR1-TERM-01-000001`) via `counters` table |
| `auth-service.ts` | Owner setup, password/PIN login, sessions, user CRUD, roles assignment, lockouts, scrypt hashing, audit |
| `rbac-service.ts` | Roles, permissions, role-permission mapping, actor context, branch scoping, hierarchy checks, role CRUD/duplicate/activate |
| `branch-service.ts` | Branch list/create/update/set-active with actor scoping |
| `feature-service.ts` | Feature definitions, enable/disable with dependency checks/CORE lock, presets, `assertFeatureWritable`, audit |
| `policy-service.ts` | Head-office policy defaults/overrides, `assertPolicy`, `listPolicies`, policy replacement from sync |
| `settings-service.ts` | Setting definitions/defaults, validation, branch policy lock for billing rates, update audit |
| `audit-service.ts` | `recordAudit`, `listAudit` with branch filtering and before/after JSON |
| `backup-service.ts` | SQLite online backup, integrity/migration validation, restore from allowed folder, history + audit |
| `device-service.ts` | Pairing code generation, one-time redemption, listing/revocation |
| `products-service.ts` | Categories and products CRUD/archive, auto-code, sold-out, price override, pricing lookup for sales, product images/options/variants/recipes support |
| `menu-image-service.ts` | Openverse search (commercial-use licenses only) and server-side image fetch with SSRF/size/MIME validation |
| `pos-sales-service.ts` | POS sale creation/listing/reading, line validation, total recomputation, barcodes, sync scheduling, audit |
| `tables-service.ts` | Zones, tables, layout, statuses, guests, waiter assignments, snapshot/preview/summary |
| `tables-shared.ts`, `tables-types.ts` | Shared table/order row readers, access assertions, activity logging, snapshot types |
| `reservations-service.ts` | Reservation list/create/update/assign/check-in/seat/complete/cancel |
| `table-orders-service.ts` | Open orders, lines, kitchen sends/statuses, notes, settle/advance/reopen, transfer, merge/unmerge, split bills, print/request bill |
| `kitchen-service.ts` | Kitchen board aggregation and ticket advancement (KDS actions) |
| `operations-service.ts` | Live operations snapshot for dashboard |
| `customers-service.ts` | Customer CRUD, order/reservation history and totals |
| `inventory-service.ts` | Inventory items CRUD/list/preview |
| `staff-service.ts` | Positions, staff, availability, branch choices/preview |
| `refund-service.ts` | Refund creation/list against POS sales or table orders; permissions |
| `sync-service.ts` | Connection config/token storage, outbox push, pull/apply, status/check, scheduler/backoff, token encryption |
| `demo-accounts-service.ts` | Dev/demo-only account seeding (`owner`, `manager`, `cashier`, `waiter`, `kitchen`) |

### Menu/products service specifics (recent behavior)

- **Categories:** list/create/update/archive; dynamic categories come from the database; validation of names/duplicates.
- **Products:** list/create/update/archive, `setSoldOut`, `setPriceOverride`.
  - Manual item code/SKU path still validates that an item code is present, with existing error text `'Item code is required.'`.
  - `autoCode: true` is opt-in. The server generates a category-based unique code and retries safely under concurrent inserts. Category prefix rule: single-word category name uses its first 3 uppercase characters; multi-word name uses initials (max 4 chars). Format is `PREFIX-001` (e.g., `HOT-001`, `SD-002`). Renderer helper `src/features/products/productCode.ts` previews codes.
  - Features/policies: menu writes honor feature flags and head-office policies such as `menu.addLocalItems`, `menu.editLocalItems`, `menu.overridePrices`, `menu.markSoldOut`.
  - Images: picker searches Openverse via main process (`menu:searchImages`) restricted to `license=by,by-sa,cc0,pdm` (commercial use + modification) and `mature=false`; `menu:fetchImage` downloads a chosen image in the main process with DNS/IP checks, redirect cap, timeout, allowed MIME types (`png/jpeg/webp/gif`) and max 2 MB, returning a data URL. Saved products store the image locally so the menu works offline.
  - UI previews product details before saving; category dropdown is DB-driven.

### POS sales specifics

- `createPosSale` authenticates actor, checks `pos.access`, feature writable state (`pos_billing`/relevant), resolves branch, validates order type/payment method/line items, looks up products/prices through `findProductForSale`, recomputes billing totals from settings, persists `pos_sales` + `pos_sale_lines`, assigns receipt number and barcode (`BILL-YYYYMMDD-...`), records audit and schedules sync.
- Supported order types in renderer: `dine-in`, `takeaway`, `delivery`, `express-bar`. Payment methods: `cash`, `lanka-qr`, `card`.
- `listPosSales`/`getPosSale` return records scoped by actor branch access; renderer Orders and POS receipt/history consume them.

### Tables, reservations and table orders specifics

- Table statuses and floor operations are persisted; snapshot includes zones, tables, open orders, recent order history (`RECENT_ORDERS` cap), catalog/waiter data needed by UI. Use `readOrder(id)` for a specific order and Customer `orderCount`/`lastOrderAt` for totals rather than assuming full history in the snapshot.
- Table-order status lifecycle: `new` → `preparing` → `ready` → `completed`, plus `cancelled`, `refunded`, and `merged`; kitchen line status progresses through `new` → `sent` → `preparing` → `ready` → `served` (or `cancelled`). Line-status and served transitions are permission-split as listed in section 5. Table-order advance/reopen/settle respect kitchen, payment and reopen permissions. Table service status values (`free`, `occupied`, `ordered`, `bill_printed`, `paid`, `reserved`, `cleaning`) are derived for the floor view from table/order state and activity.
- Bill operations: request bill, print bill, split bill (equal/custom/item-based via `bill_splits` and `bill_split_lines`), merge tables (`table_merges`/`table_merge_members`), unmerge, transfer.
- Activity log in `table_activity` records table/order actions.

### Auth / RBAC specifics

- Setup owner only allowed when no users exist.
- `listPinUsers` returns minimal identity (id, full name, roles, hasPin) for the profile picker.
- Login failures tracked in `login_attempts`; unlock requires a manager/authorized user and manager PIN via `auth:unlockUser`.
- Roles:
  - Built-in `is_system` roles cannot be updated, deleted, or deactivated; duplicate a role to customize it.
  - Custom role keys are always namespaced with `custom_`.
  - Non-global actors cannot grant permissions they do not hold or manage roles with broader access.
  - `owner` and `system_admin` are global (all branches, all 66 permissions).
  - `branch_manager` can assign `cashier`, `waiter`, `kitchen_staff`, plus custom roles whose permissions are a subset of their own.
  - Assigning/deactivating roles and creating/updating custom roles require `staff.manageLocal` policy where applicable; branch-scoped users cannot manage `head_office` users.
  - Role mutations are audited.
- User records include profile/employee fields (`email`, `phone`, `employeeId`, `employmentStatus`, `branchId`, `profileImage`) and may have origin `branch`/`head_office`, rename-required flags from head-office sync.

### Feature/policy/settings specifics

- `feature-service` enforces dependencies on enable/disable and never allows CORE features to be disabled. Changes audit and schedule sync.
- `settings-service` validates allowed option values (languages `en/si/ta`, currency `LKR`, date format `DD/MM/YYYY`, timezone `Asia/Colombo`) and protects billing keys behind `billing.overrideRates` when connected to head office; otherwise head-office values override local changes.

---

## 7. Database

SQLite database files:

- Production/dev: `<Electron userData>/restaurant_pos.db`
- Demo: `<Electron userData>/restaurant_pos.demo.db` (used with `--demo`)
- Tests create temporary DBs.

Pragmas on open: `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON`.

Schema is defined by **35 migrations** (`002_foundation_tables.sql` through `036_rbac_complete.sql`; names are the source of truth). No `database/schema` directory exists. There are **49 application tables** after all migrations.

### Table groupings (49 tables)

**Auth, users, access, branches**

- `users`: id, username, full name, scrypt password hash/salt, active flag, profile/employee fields, sync origins/rename state, PIN hash/salt/updated, role hints, branch.
- `user_roles`: user ↔ role join.
- `roles`: id, key, name, description, is_system, is_active, timestamps.
- `permissions`: id, key, description, created_at.
- `role_permissions`: role ↔ permission join.
- `user_sessions`: token_hash, user_id, expires_at, revoked_at, created_at.
- `login_attempts`: username, failure_count, locked_until, updated_at.
- `branches`: uid, name, code, address, phone, active, timestamps.
- `user_branch_assignments`: user_id, branch_id, is_primary.
- `devices`: name, pairing code hash/salt/expiry, status, paired/last-seen/revoked timestamps.

**Configuration, features, audit, backup**

- `settings`: key, value_json, updated_at, updated_by.
- `feature_definitions`: key, name, classification (CORE/OPTIONAL), enabled, dependencies_json.
- `preset_definitions`: key, name, description.
- `preset_features`: preset_key, feature_key, enabled.
- `branch_features`: key, enabled (head-office branch overrides).
- `branch_policies`: key, enabled.
- `head_office_settings`: key, value_json, updated_at.
- `audit_logs`: user_id, action, module, record_ref, before/after JSON, created_at, uid, branch_id, context_json.
- `backup_history`: file_path, created_at, size_bytes, validated.

**Tables, floor, reservations, orders, kitchen**

- `zones`: key, name, description, sort_order, uid, is_archived.
- `dining_tables`: number, shape, seats, zone_id, status, layout x/y/width/height, waiter name/user, occupancy_started_at, notes, active flag, active_reservation_id, guests, last_order_at, min_charge_cents, uid.
- `waiter_sections`: user_id, zone_id, uid.
- `reservations`: customer_id, table_id, reservation_at, guests, status, payment_status, notes, checked_in_at, preferred_zone_id, special_requests, uid.
- `table_orders`: order_no, table/customer/reservation ids, order type/status/payment fields, totals (discount/service/tax cents), note, split/merge fields, timestamps, platform/external order fields and fees, uid, kitchen-ticket flag, bill_requested_at, branch_id.
- `order_lines`: order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order, uid, kitchen status/sent/ready/served timestamps, cancel_reason, station.
- `table_activity`: table_id, order_id, actor_id, action, from/to status, detail_json, created_at, uid.
- `table_merges`: merge_no, primary_table_id, order_id, status, timestamps, uid.
- `table_merge_members`: merge_id, table_id, uid.
- `bill_splits`: split_no, order_id, customer_label, amount_cents, status, uid.
- `bill_split_lines`: split_id, order_line_id, quantity, amount_cents, uid.

**Menu/products**

- `product_categories`: key, name, description, sort_order, is_archived, uid, origin_branch_uid.
- `products`: sku, name, description, category_id, price/cost cents, image_ref, badge, tags_json, modifiers_json, availability/stock/archive/sort fields, uid, origin_branch_uid, station, tax_group.
- `product_variants`: product_id, name, price_delta_cents, sort, archived.
- `product_option_groups`: product_id, name, min_select, max_select, sort, archived.
- `product_option_choices`: group_id, name, price_delta_cents, sort, archived.
- `product_recipes`: product_id, inventory_item_id, quantity.
- `branch_product_state`: uid, product_uid, is_sold_out, price_override_cents.

**Sales, refunds, inventory, staff, delivery**

- `pos_sales`: receipt_no, order_type, payment method/status, money fields in cents, tendered/change, reference, terminal, cashier id/name, note, barcode, branch_id, uid.
- `pos_sale_lines`: sale_id, product_id, name, unit_price_cents, quantity, modifiers_json, line_total_cents, sort_order, uid.
- `bill_barcodes`: sale_id, barcode, generated_at, scanned_at.
- `refunds`: sale_id/order_id, receipt_no, amount_cents, payment_method, reason, created_by/name, created_at, branch_id.
- `inventory_items`: uid, sku, name, category, unit, stock_tracked, stock_qty, reorder_level, branch_id, timestamps.
- `staff`: uid, name, email, phone, position_id, branch (text), active, branch_id, timestamps.
- `positions`: uid, name, description, sort_order.
- `staff_availability`: uid, staff_id, day_of_week, start_time, end_time.
- `employees`: HR-style employee_id, full_name, outlet, role, is_active.
- `employee_attendance`: employee_id, clock in/out, date, total hours, late/early/overtime flags/hours.
- `delivery_webhook_events`: platform, external_order_id, event_type, webhook_data, signature_verification, verification_status, processed/timestamps.

**Sync and infrastructure**

- `schema_migrations`: name, applied_at.
- `seed_history`: name, applied_at.
- `counters`: name, value.
- `sync_connection`: server_url, branch_id, branch_code, branch_name, connected_at, updated_at, enabled.
- `sync_state`: applying flag, pull_cursor, last_success_at, last_error, last_push_attempt_at, failed_count.
- `sync_outbox`: seq (auto), table_name, row_uid, op, created_at. Populated by triggers from migration `019_sync_outbox_triggers.sql`; `018_sync_outbox.sql` creates the table.

### Indexes, triggers and migrations

- Tables/reservations/orders have dedicated indexes for FKs/statuses/order numbers (e.g., `014_tables_indexes.sql`, `035_customer_totals_index.sql`).
- `019_sync_outbox_triggers.sql` installs insert/update/delete triggers that write outbox entries with row `uid`; delete triggers use `OLD.uid`.
- `011_money_cents.sql` converted money fields to integer cents.
- `021_phase3_menu_policies.sql` adds menu policies/origins; `024_branches.sql` branches; `025_access_model.sql` branch/user-role model; `027_menu_attributes.sql` and `028_menu_options.sql` product station/tax/options/variants; `036_rbac_complete.sql` complete RBAC permissions/roles.
- Migration list: `002_foundation_tables`, `003_tables_module`, `004_tables_srs`, `005_products_module`, `006_pos_sales`, `007_barcode_bills`, `008_employee_attendance`, `009_delivery_platform_integration`, `010_add_uid`, `011_money_cents`, `012_pos_sales_barcode`, `013_counters`, `014_tables_indexes`, `015_reservation_checkin`, `016_tables_stage4`, `017_inventory_items`, `018_sync_outbox`, `019_sync_outbox_triggers`, `020_staff`, `021_phase3_menu_policies`, `022_login_attempts`, `023_sync_enabled`, `024_branches`, `025_access_model`, `026_devices`, `027_menu_attributes`, `028_menu_options`, `029_order_line_kitchen_status`, `030_order_line_station`, `031_refunds`, `032_pos_kitchen_tickets`, `033_users_email`, `034_bill_requested`, `035_customer_totals_index`, `036_rbac_complete`.

---

## 8. Seed Data

Seeds are recorded by filename in `seed_history`; `INSERT OR IGNORE` and guards make them safe to re-run on existing DBs. Never edit an applied seed for existing databases; add a new seed file.

### Production seeds (`database/seeds/`, 15 files)

`002_foundation_seed.sql`, `003_dashboard_capabilities_seed.sql`, `004_tables_module_seed.sql`, `005_products_module_seed.sql`, `005_tables_srs_seed.sql`, `006_inventory_manage_seed.sql`, `007_staff_seed.sql`, `008_access_model_seed.sql`, `009_devices_seed.sql`, `010_kitchen_seed.sql`, `011_operations_seed.sql`, `012_permission_fixes_seed.sql`, `013_waiter_seed.sql`, `014_rbac_permissions_seed.sql`, `015_rbac_feature_seed.sql`.

Canonical production database after migrations + production seeds:

- **11 roles**, **66 permissions**, **227 role_permissions**
- **30 feature definitions**, **9 presets**, **31 preset_features**
- **15 DB settings** (service supplies extra defaults at read time: `kds.enabled=false`, `kds.endpointUrl=''`, `printer.receiptName=''`, `printer.receiptFooter=''`, `security.idleLockMinutes=5`, `security.pinLoginUserId=0`, `kitchen.warnMinutes=5`, `kitchen.lateMinutes=15`)
- **3 branches**: Main Branch (`BR1`), Colombo Fort Branch (`BR2`), Kandy Branch (`BR3`)
- **1 zone**: Main Dining (`main_dining`)
- **5 categories** and **6 products**, both inserted by migration `005_products_module.sql` (not seed files): Hot Dishes, Cold Dishes, Appetizer, Dessert, Beverages; products `KT-101` Seafood Cheese Kottu, `FR-204` Chicken Fried Rice Combo, `PR-318` Devilled Negombo Prawns, `DR-402` Ceylon Spiced Iced Coffee, `BR-511` Mutton Dum Biriyani, `DS-607` Steamed Kithul Wattalappam
- **12 sync_outbox rows** and 1 `sync_state` row, 1 `sync_connection` row
- No users, tables, customers, orders, staff, inventory, devices, audit logs, backups, reservations, splits, refunds, sessions, branch policies/features, counters.

### Demo seeds (`database/seeds-demo/`, 3 files)

`001_tables_demo_seed.sql`, `002_tables_srs_demo_seed.sql`, `003_menu_demo_seed.sql`.

Applied only when `includeDemo: true` (unpackaged app or tests) and guarded against existing production data. Combined demo state after migrations + production seeds + demo seeds:

- **7 zones** (adds Terrace, Outdoor, VIP Lounge, Indoor, AC Section, Rooftop)
- **7 categories** (adds Soup, Grill)
- **22 products** (6 migration + 16 demo items; demo menu items have sample images from `src/assets/food/` with credits in `src/assets/food/CREDITS.md`)
- **30 dining tables** `T-01`…`T-30` across zones, with a mix of available/occupied/reserved/cleaning statuses and seats 2–8
- **10 customers** (including Walk-in Guest)
- **8 reservations**
- **15 table orders**, **19 order lines**, **6 table_activity** rows
- **142 sync_outbox rows**, **18 seed_history rows**
- Demo menu samples exist only in demo seeds and renderer demo data; they must not ship to production installs.

### Demo accounts

`demo-accounts-service.ts` / `scripts/demo/demo-accounts.cjs` create dev-only accounts, only in the demo DB or via explicit script, never production:

| Username | Full name | Role | PIN |
| --- | --- | --- | --- |
| `owner` | Demo Owner | `owner` | `1000` |
| `manager` | Demo Branch Manager | `branch_manager` | `2000` |
| `cashier` | Demo Cashier | `cashier` | `3000` |
| `waiter` | Demo Waiter | `waiter` | `4000` |
| `kitchen` | Demo Kitchen Staff | `kitchen_staff` | `5000` |

Shared demo password: `DemoPass123!`. Demo accounts also exist in the browser mock.

### Canonical roles at a glance

| Role key | Name | Permissions count |
| --- | --- | --- |
| `owner` | Owner / Director | 66 (all) |
| `system_admin` | System Administrator | 66 (all) |
| `branch_manager` | Branch Manager | 38 |
| `cashier` | Cashier | 12 |
| `captain` | Captain / Head Waiter | 11 |
| `waiter` | Waiter | 9 |
| `bartender` | Bartender | 6 |
| `kitchen_staff` | Kitchen Staff / Chef | 5 |
| `storekeeper` | Storekeeper | 5 |
| `accountant` | Accountant | 5 |
| `delivery_rider` | Delivery Rider | 4 |

### Feature seed state (default enabled/disabled)

All 30 features are seeded by production seeds. Enabled by default: `foundation`, `auth`, `rbac`, `settings`, `audit`, `feature_flags`, `dashboard`, `pos_billing`, `orders`, `tables`, `kitchen_kot`, `menu_management`, `inventory`, `suppliers`, `customers`, `cash_management`, `day_end_closing`, `reports_analytics`, `staff`. Disabled by default: `delivery_platforms` (CORE but seeded off), `localization`, `taxes`, `service_charge`, `cash_rounding`, `backup`, `multi_branch`, `table_timers`, `table_min_charge`, `ubereats_integration`, `pickme_integration`. See section 10 for the full table, dependencies and presets.

### Setting defaults

Seeded in `settings` (values stored JSON):

`restaurant.name = "My Restaurant"`, `branch.name = "Main Branch"`, `branch.code = "BR1"`, `terminal.id = "TERM-01"`, `localization.language = "en"`, `localization.currency = "LKR"`, `localization.dateFormat = "DD/MM/YYYY"`, `localization.timezone = "Asia/Colombo"`, `billing.taxEnabled = true`, `billing.taxRate = 8`, `billing.serviceChargeEnabled = true`, `billing.serviceChargeRate = 10`, `billing.cashRounding = "none"`, `system.backupLocation = ""`, `restaurant.details = {}`.

Service-supplied additional defaults (not in the seed table): `kds.enabled=false`, `kds.endpointUrl=''`, `printer.receiptName=''`, `printer.receiptFooter=''`, `security.idleLockMinutes=5`, `security.pinLoginUserId=0`, `kitchen.warnMinutes=5`, `kitchen.lateMinutes=15`.

Allowed values: language `en`/`si`/`ta`; currency `LKR`; date format `DD/MM/YYYY`; timezone `Asia/Colombo`. Billing keys are locked when connected to head office unless the branch policy `billing.overrideRates` is on; head-office values take precedence otherwise.

---

## 9. Authentication, Users and RBAC

### Sign-in and session flow

1. App starts signed out always (`useAuth` does not restore the last session), showing `LoginPage`.
2. If no users exist, the page offers owner setup (`auth:setupOwner`). Otherwise it shows a profile-picker flow:
   - user profile selection (`auth:listPinUsers`),
   - role selection when ambiguous (`roleGroups.ts`),
   - PIN pad (`auth:loginPin`) or username/password (`auth:login`).
3. Session validation (`auth:session`) yields `AuthIdentity`: user, roles, permissions, branch IDs.
4. Idle lock (`useIdleLock`, default 5 minutes from `security.idleLockMinutes`) signs the user out after inactivity; the kitchen route `/kitchen` never idle-locks. Locking or switching users while a POS order is unfinished calls `registerBeforeSignOut` handlers.
5. `switchUser` resets URL, logs out and returns to login. Sign-in is not persisted across app restarts.

### Auth security details

- Password/PIN hashing: `scrypt`, 64-byte key, per-value salt; hashes never leave main process.
- Sessions: 4 hours for password login; 12 hours for PIN login; tokens stored SHA-256 hashed in `user_sessions`; revocable.
- Lockout: 5 failed attempts for 5 minutes per account/PIN key (`login_attempts`). A manager can unlock with `auth:unlockUser` using their PIN.
- PIN: 4–6 digits, set/changed via `auth:setPin`/`auth:changePin`; `must_change_pin` supported.
- Users can be deactivated (`setUserActive`); user creation/update/reset/pin operations require `users.manage` and are scoped by actor branch/role hierarchy.
- Users from head office may carry `origin = head_office` and `rename_required` / `pending_username` sync markers. Branch-scoped admins cannot manage `head_office` users.
- Forgot password? There is no email reset; an administrator resets passwords via Users/Emp. management.

### Roles and permissions

The permission catalog has 66 keys across `app`, `dashboard`, `pos`, `orders`, `billing`, `payments`, `tables`, `kitchen`, `menu`, `categories`, `inventory`, `suppliers`, `purchases`, `customers`, `staff`, `roles`, `users`, `settings`, `audit`, `backup`, `reports`, `operations`, `cash`, `expenses`, `shifts`, `branches`, `features`, `devices`, `delivery_platforms`, `attendance`, and refund/discount actions.

All 66 permission keys:

`app.access`, `attendance.manage`, `attendance.view`, `audit.export`, `audit.view`, `backup.create`, `backup.restore`, `billing.print`, `billing.reopen`, `branches.manage`, `branches.view`, `cash.view`, `categories.manage`, `categories.view`, `customers.manage`, `customers.view`, `dashboard.export`, `dashboard.view`, `delivery_platforms.manage`, `delivery_platforms.view`, `devices.manage`, `discount.apply`, `discount.approve`, `expenses.manage`, `expenses.view`, `features.manage`, `inventory.manage`, `inventory.view`, `kitchen.updateStatus`, `kitchen.view`, `menu.manage`, `menu.markSoldOut`, `menu.view`, `operations.view`, `orders.cancelSent`, `orders.create`, `orders.view`, `payments.take`, `pos.access`, `purchases.manage`, `purchases.view`, `refunds.approve`, `refunds.issue`, `reports.export`, `reports.view`, `reports.viewAll`, `reports.viewBranch`, `reports.viewShift`, `reservations.manage`, `roles.manage`, `roles.view`, `settings.manage`, `settings.view`, `shifts.manage`, `shifts.view`, `staff.manage`, `staff.view`, `suppliers.manage`, `suppliers.view`, `tables.assign_waiter`, `tables.manage`, `tables.modify_others`, `tables.operate`, `tables.view`, `users.manage`, `users.view`.

Built-in role permission sets (verified):

- `owner`, `system_admin` (66): all permissions.
- `branch_manager` (38): `app.access`, `audit.view`, `backup.create`, `billing.print`, `branches.view`, `cash.view`, `customers.view`, `dashboard.view`, `devices.manage`, `discount.apply`, `inventory.manage`, `inventory.view`, `kitchen.updateStatus`, `kitchen.view`, `menu.manage`, `menu.markSoldOut`, `menu.view`, `operations.view`, `orders.cancelSent`, `orders.create`, `orders.view`, `payments.take`, `pos.access`, `refunds.issue`, `reports.view`, `reports.viewBranch`, `reservations.manage`, `roles.view`, `settings.view`, `staff.manage`, `staff.view`, `tables.assign_waiter`, `tables.manage`, `tables.modify_others`, `tables.operate`, `tables.view`, `users.manage`, `users.view`.
- `cashier` (12): `app.access`, `billing.print`, `customers.view`, `dashboard.view`, `discount.apply`, `orders.create`, `orders.view`, `payments.take`, `pos.access`, `reports.view`, `reports.viewShift`, `reservations.manage`.
- `captain` (11): `app.access`, `billing.print`, `dashboard.view`, `menu.view`, `orders.view`, `reservations.manage`, `tables.assign_waiter`, `tables.manage`, `tables.modify_others`, `tables.operate`, `tables.view`.
- `waiter` (9): `app.access`, `billing.print`, `dashboard.view`, `menu.view`, `orders.create`, `orders.view`, `reservations.manage`, `tables.operate`, `tables.view`.
- `kitchen_staff` (5): `app.access`, `kitchen.updateStatus`, `kitchen.view`, `menu.markSoldOut`, `menu.view`.
- `bartender` (6): `kitchen_staff` permissions + `dashboard.view`.
- `storekeeper` (5): `app.access`, `dashboard.view`, `inventory.manage`, `inventory.view`, `suppliers.view`.
- `accountant` (5): `app.access`, `cash.view`, `dashboard.view`, `reports.view`, `settings.view`.
- `delivery_rider` (4): `app.access`, `dashboard.view`, `orders.view`, `tables.view`.

### RBAC administration rules

- Built-in roles are immutable and cannot be deactivated/deleted; duplicate then customize (`rbac:duplicateRole`).
- Custom role keys are always prefixed `custom_`.
- Global actors: `owner`, `system_admin`. Other actors cannot grant permissions they lack or modify roles with more access than their own.
- `branch_manager` can assign only `cashier`, `waiter`, `kitchen_staff`, and custom roles whose permission set is a subset of their own.
- Policy `staff.manageLocal` (default true) governs local staff management when connected to head office.
- Branch-scoped actors cannot manage `head_office` users.
- All role mutations are audited.

### Access profiles and landing screens

`src/features/auth/access.ts` maps permissions/roles to visible views and landing screen. Permission → view mapping:

`dashboard.view→dashboard`, `pos.access→pos`, `orders.view→orders`, `tables.view→tables`, `menu.view→products`, `customers.view→customers`, `inventory.view→inventory`, `staff.view→staff`, `kitchen.view→kitchen`, `reports.view`/`operations.view→reports`, `settings.view→settings`, `users.view→employees`, `roles.view`/`roles.manage→roles`.

Canonical profiles:

| Role | Views | Landing |
| --- | --- | --- |
| `owner`, `system_admin`, `branch_manager` | all views | `dashboard` |
| `cashier` | `pos`, `orders` | `pos` |
| `waiter` | `tables`, `orders` | `tables` |
| `kitchen_staff` | `kitchen` | `kitchen` |

Landing preference order: `pos`, `kitchen`, `tables`, `employees`, `roles`, `dashboard`, `orders`, `products`, `inventory`, `customers`, `staff`, `reports`, `settings`. Custom roles derive views from their permissions; direct URLs outside a role's allowed views redirect to landing or `NoAccessScreen`.

---

## 10. Feature Flags, Presets and Policies

### Feature flags (30 definitions)

`feature_definitions` stores `key`, `name`, `classification` (`CORE`/`OPTIONAL`), `enabled`, `dependencies_json`. Rules:

- CORE features cannot be disabled by branches.
- `setFeatureEnabled` enforces dependencies when enabling or disabling.
- `assertFeatureWritable(key)` gates feature-backed writes.
- Changes audit and schedule sync.
- When connected, head-office branch features take precedence via sync.

| Key | Name | Class | Seeded | Dependencies |
| --- | --- | --- | --- | --- |
| `foundation` | Application Foundation | CORE | on | — |
| `auth` | Authentication | CORE | on | `foundation` |
| `rbac` | Roles and Permissions | CORE | on | `auth` |
| `settings` | System Settings | CORE | on | `foundation` |
| `audit` | Audit Logs | CORE | on | `foundation` |
| `feature_flags` | Feature Flags | CORE | on | `foundation` |
| `dashboard` | Main Dashboard | CORE | on | `foundation` |
| `pos_billing` | POS Billing | CORE | on | `dashboard` |
| `delivery_platforms` | Delivery Platforms | CORE | **off** | — |
| `orders` | Orders | OPTIONAL | on | `dashboard` |
| `tables` | Tables & Floor Plan | OPTIONAL | on | `dashboard` |
| `kitchen_kot` | Kitchen KOT | OPTIONAL | on | `dashboard` |
| `menu_management` | Menu Management | OPTIONAL | on | `dashboard` |
| `inventory` | Inventory | OPTIONAL | on | `dashboard` |
| `suppliers` | Suppliers | OPTIONAL | on | `inventory` |
| `customers` | Customers | OPTIONAL | on | `dashboard` |
| `cash_management` | Cash Management | OPTIONAL | on | `dashboard` |
| `day_end_closing` | Day-End Closing | OPTIONAL | on | `cash_management` |
| `reports_analytics` | Reports & Analytics | OPTIONAL | on | `dashboard` |
| `staff` | Staff Directory | OPTIONAL | on | `dashboard` |
| `localization` | Localization | OPTIONAL | off | `settings` |
| `taxes` | Tax Configuration | OPTIONAL | off | `settings` |
| `service_charge` | Service Charge | OPTIONAL | off | `settings` |
| `cash_rounding` | Cash Rounding | OPTIONAL | off | `taxes` |
| `backup` | Local Backup | OPTIONAL | off | `settings` |
| `multi_branch` | Multiple Branches | OPTIONAL | off | `settings` |
| `table_timers` | Seat and Last-Order Timers | OPTIONAL | off | `tables` |
| `table_min_charge` | Table and Area Minimum Charges | OPTIONAL | off | `tables` |
| `ubereats_integration` | Uber Eats Integration | OPTIONAL | off | `delivery_platforms` |
| `pickme_integration` | PickMe Food Integration | OPTIONAL | off | `delivery_platforms` |

### Presets (9)

Presets set all CORE features on plus the preset's listed OPTIONAL features, and disable all other optional features. `delivery_setup` has no optional list (CORE features only).

| Preset | Name | Optional features enabled |
| --- | --- | --- |
| `bakery` | Bakery | `localization`, `taxes` |
| `bar` | Bar | `cash_rounding`, `localization`, `service_charge`, `taxes` |
| `cafe` | Café | `localization`, `service_charge`, `taxes` |
| `chain` | Chain | `backup`, `localization`, `multi_branch`, `service_charge`, `taxes` |
| `delivery_setup` | Delivery Platform Setup | none |
| `family_restaurant` | Family Restaurant | `cash_rounding`, `localization`, `service_charge`, `taxes` |
| `fine_dining` | Fine Dining | `localization`, `multi_branch`, `service_charge`, `taxes` |
| `hotel_restaurant` | Hotel Restaurant | `backup`, `cash_rounding`, `localization`, `multi_branch`, `service_charge`, `taxes` |
| `kade` | Kade | `cash_rounding`, `localization`, `taxes` |

### Head-office policies (7 keys)

Policies are stored in `branch_policies` when pulled from the server; defaults live in `policy-service.ts`. Unconnected branches treat all policies as enabled with `source: 'unconnected'`. Connected branches use branch rows if present, otherwise defaults. `assertPolicy` throws `POLICY_DISABLED` with message `"Controlled by head office: ..."`.

| Policy key | Default | Meaning |
| --- | --- | --- |
| `menu.markSoldOut` | on | Branch may mark menu items sold out |
| `menu.addLocalItems` | off | Branch may add local-only menu items |
| `menu.editLocalItems` | off | Branch may edit/archive its own local menu items |
| `menu.overridePrices` | off | Branch may change selling price of head-office items |
| `staff.manageLocal` | on | Branch may create/disable its own staff accounts |
| `billing.overrideRates` | off | Branch may change tax, service charge, cash rounding |
| `features.manageLocal` | off | Branch may toggle optional features locally |

`PolicyView` contains `enabled`, `source: 'branch' | 'default' | 'unconnected'`, and `lockedByHeadOffice`. `policies:list` exposes it; renderer uses this for lock indicators in Settings and menu screens.

---

## 11. Frontend Shell and State

### Entry and shell

- `src/main.tsx` mounts `App`; `src/App.tsx` renders `<SessionGate />`.
- `SessionGate` uses `useAuth`:
  - If signing in/restoring, shows a splash.
  - If no token/identity, shows `LoginPage`.
  - Otherwise renders `AppShell`.
- `AppShell` (`src/features/shell/AppShell.tsx`):
  - Wraps routes in `HashRouter` (in app root usage) and lazy-loads pages via `React.lazy`/`Suspense`.
  - Uses `useAppSettings`, `useFeatureFlags`, `usePolicies`, `useIdleLock`, device/sync status hooks.
  - Builds navigation from `navigation.ts` filtered by feature flags, permissions and access profile.
  - Renders `AppSidebar`, `TopNavigation` (branch/terminal, device/sync status, theme, user menu), page routes, `SignInDialog` (for re-auth), and `NoAccessScreen` for forbidden routes.
  - Handles `registerBeforeSignOut` cleanup on lock/switch-user (e.g., unfinished POS order).
  - Kitchen route is exempt from idle lock.
  - Redirects direct URLs not in the role's views to landing profile or no-access.

### Routes

Main shell routes:

| Path | Page | Gate notes |
| --- | --- | --- |
| `/` | redirect to landing | — |
| `/dashboard` | `DashboardPage` | `dashboard` feature, `dashboard.view` |
| `/pos` | `POSPage` | `pos_billing`, `pos.access` |
| `/orders` | `OrdersPage` | `orders`, `orders.view` |
| `/orders/:orderId` | `OrdersPage` detail | same |
| `/tables` | `TablesPage` | `tables`, `tables.view`; supports `?status=` filter |
| `/tables/reservations` | `TablesPage` reservations | `tables`, reservations permissions |
| `/products` | `ProductsPage` | `menu_management`, `menu.view` (management actions need `menu.manage`) |
| `/customers` | `CustomersPage` | `customers`, `customers.view` |
| `/inventory` | `InventoryPage` | `inventory`, `inventory.view` |
| `/staff` | `StaffPage` | `staff`, `staff.view` |
| `/kitchen` | `KitchenPage` | `kitchen_kot`, `kitchen.view`; never idle-locks |
| `/reports` | `ReportsPage` | `reports_analytics` + report perms |
| `/delivery-orders` | `DeliveryOrdersPage` (placeholder) | `delivery_platforms`, `delivery_platforms.view`; not in `NAVIGATION_GROUPS` |
| `/settings` | `SettingsPage` | `foundation`/settings permissions |
| `/employees` | `EmployeesPage` | `users.view` |
| `/roles` | `RolesPage` | `roles.view`/`roles.manage` |
| fallback `*` | redirect `/` | — |

`navigation.ts` also defines hidden `implemented: false` entries for future screens: `/takeaway`, `/categories`, `/suppliers`, `/sales`, `/payments`, `/branches`, `/approvals`, `/feature-access`. `src/features/attendance/AttendancePage.tsx` exists but is not routed or nav-linked.

### Navigation model in `navigation.ts`

- `AppView` union: `dashboard`, `pos`, `orders`, `tables`, `products`, `customers`, `inventory`, `staff`, `kitchen`, `reports`, `settings`, `employees`, `roles`, `coming-soon`.
- `NavigationItem`: `key`, `label`, `path`, `icon` (lucide), `featureKey`, `permission`, `view`, optional `module`, `badge`, `implemented`, `children`.
- `getVisibleNavigation` filters by enabled feature, permissions, and access views.
- Route helpers: `ROUTE_PATHS`, `resolveRoute`, `pathForView`.

### Hooks and state

| Hook / store | Purpose |
| --- | --- |
| `src/hooks/useAuth.ts` | In-memory token/identity, login/logout, PIN login, setup, PIN change, lock/unlock; deliberately starts signed out |
| `src/hooks/useFeatureFlags.ts` | Loads features via `features:list`, exposes helper checks; refreshable |
| `src/hooks/usePolicies.ts` | Loads `policies:list`; returns policy map for UI locks |
| `src/hooks/useIdleLock.ts` | Inactivity timer from settings; kitchen exempt; calls registered sign-out handlers |
| `src/features/shell/hooks/useAppSettings.ts` | Loads `settings:get`; defaults `restaurant.name=LankaServe RMS`, `branch.name=Main Branch`, `terminal.id=TERM-01`, `localization.timezone=Asia/Colombo`; updates live after settings save |
| `useDeviceStatus` / `useSyncStatus` | Top-nav device/sync status and `sync:applied` refresh |
| `useProductCatalog` (`src/features/pos/hooks/`) | Loads DB menu via `menu:categories`/`menu:products`; falls back to bundled demo menu |
| `usePosOrder` / `usePosUi` | POS cart, order type, payment, dialogs, held orders/archive persistence |
| `useTablesData` (`src/features/tables/hooks/`) | Loads tables snapshot/preview, reservations, refresh/actions |
| `useOrdersState` | Merges POS sales + table orders, filters and detail state |
| `useDashboardState` / `useOperationsSnapshot` | Dashboard demo analytics + live operations board |
| `useCustomers` | Customer stats/list/detail state |

### Renderer-local persistence

- `lankaserve.theme` — theme preference (`light`/`dark`/`system`), default `system`; resolved via `prefers-color-scheme`.
- `lankaserve.pos.held-orders` — held POS orders, localStorage.
- `lankaserve.pos.bill-archive` — archived POS bills, capped at 200.
- Browser mock stores its simulated DB under `mock_*` localStorage keys, including menu state `mock_menu_state_v2` and auth/session data.

### Services and types

- `src/services/ipc.ts`: `getElectronApi`, `usingBrowserMock`, `unwrap`.
- `src/services/browserMock.ts`: full `ElectronApi` mock. It boots with demo users/sessions, simulates most namespaces, but has demo-mode shortcuts and restrictions (e.g., sync connection disabled/refused in browser, image search/fetch not available in the same way, mock menus use localStorage). It is for UI development only, not a security boundary.
- `src/types/electron-api.d.ts`: canonical renderer API types (`ElectronApi`, `IpcResult`, `AuthIdentity`, table/reservation/order/menu/policy records, etc.). Keep in sync with preload and mock.

---

## 12. UI System and Per-Screen Walkthrough

### Visual system and layout

- **Fonts:** `@fontsource/inter`; CSS tokens `--font-heading` and `--font-body` use Inter with system fallbacks.
- **Theme:** light/dark/system. Semantic CSS custom properties are defined in `src/index.css` (e.g., `--bg: #F3EEE7`, `--surface: #FFFDFC` in light mode) with dark overrides; global layout rules in `src/App.css` and `src/features/shell/shell.css`, feature styles co-located (`tables.css`, `waiter.css`, `ProductsPage.css`, etc.). Theme preference persists in `lankaserve.theme`.
- **Icons:** `lucide-react`.
- **Shell layout:** fixed left sidebar with grouped navigation; top bar with branch/terminal identity, live device/sync indicators, theme control and user menu; scrollable content area with consistent cards, tables, pills, modals/dialogs.
- **Interaction patterns:** popups/dialogs use the existing `pos-dialog` visual conventions; modals have backdrop + close; forms show inline errors; destructive actions confirm; loading/empty/error states are explicit; feature/permission-restricted actions are hidden or disabled with lock hints where head-office policies apply.
- **Responsive behavior:** layout uses flexible grids; table floor plan supports drag/layout editing, POS uses sidebar/filter rail + product grid + current ledger; kitchen board is column-based.

### Per-screen walkthroughs

#### Login (`src/features/auth/LoginPage.tsx`, `SessionGate.tsx`)

- First run (no users): owner setup form creates the owner account.
- Returning: pick a user profile from PIN users, choose role if the user has multiple role groups, then enter PIN (numeric pad) or switch to username/password.
- Locked accounts can be unlocked with manager credentials/PIN.
- Supports PIN change flow via auth methods.
- Always starts signed out on app launch.

#### Dashboard (`src/features/dashboard/`)

- Header with date/time/greeting and demo badge where demo data is shown.
- KPI cards, sales overview/trend charts, order status chart, payment breakdown, top-selling items, featured menu item, low-stock alerts, table status panel, recent transactions, quick actions.
- Live operations board calls `operations:snapshot` (`useOperationsSnapshot`). Analytics/top items/payments/recent transactions use demo state/data when backend data is absent (`demoData.ts`). Does not pretend all widgets are live.

#### POS (`src/features/pos/`)

- **Layout:** top bar (branch/terminal, order type, quick actions), category sidebar/filters, search/voice search, product grid cards with image/price/badges, current order ledger with quantities/notes/options, summary and checkout.
- **Catalog:** DB menu via `useProductCatalog` (`menu:categories`, `menu:products`); falls back to demo menu data (`data/sampleData.ts`) if no DB menu/empty. Products show sold-out state, tags, badges, station.
- **Order types:** `dine-in`, `takeaway`, `delivery`, `express-bar` via `OrderTypeSelector`; delivery platform selection hook exists.
- **Search/filter:** `MenuSearch` with text search, category filters, filter rail, quick-serve (`quick` tag) and voice search via Web Speech API when available.
- **Cart:** add from product card; options/modifiers dialog (`ProductOptionsDialog` for product option groups/variants/modifiers); quantity change, notes, remove; held orders persisted to `lankaserve.pos.held-orders`; recall dialog; `registerBeforeSignOut` warns/handles unfinished order.
- **Checkout:** `CheckoutDialog` shows subtotal → service charge → tax → discount → cash rounding (from settings), payment methods cash / Lanka QR / card, tendered/change, reference; creates sale via `pos:createSale`; validation errors shown inline.
- **Receipts/printing:** `ReceiptView`, `PrintReceiptDialog`, receipt QR/barcode components, printing via `printer:printReceipt` (Electron print with 58/80 mm paper width) and bill archive localStorage (max 200) plus DB sale records.
- **Barcode/QR tools:** `QRScanDialog`, `BillScanDialog`, `qr-encoder.ts`, `qr-decoder.ts`, `qr-util.ts` support scanning/entering bill codes; backend resolves by barcode/receipt.
- **Kitchen send:** from POS, `tableOrders:sendFromPos`/`kds` flow can create a kitchen ticket/order line set (keyed to `orders.create` and/or `kitchen.view`/`tables.operate` depending on channel).
- **Images:** `FoodImage` resolves local/bundled images or saved local menu images; `menuImages.ts` helper maps refs to UI sources.

#### Orders (`src/features/orders/`)

- Loads POS sales (`pos:listSales`) and table orders from tables snapshot/API; summary cards, toolbar filters/search/status, table list, detail view (`/orders/:orderId`).
- Actions include view details/lines/totals, cancel with reason (permission `orders.cancelSent` or service rules), refund with reason (`refunds:create`, `refunds.issue`/approval), reprint receipt. Status utilities in `orderStatus.ts`.

#### Tables and Reservations (`src/features/tables/`)

- **Views:** floor plan (drag/layout, zones, shapes, statuses, occupancy/timer info) and list view, status filter via query param, zone tabs, summary counts.
- **Table operations:** create/edit/delete tables, edit layout (`tables:saveLayout`), set status, assign waiter (table or zone), set/seat guests, transfer, merge/unmerge tables, open/continue order, split bill, request/print bill. Optional feature flags `table_timers` and `table_min_charge` come from AppShell into tables UI.
- **Order panel (`TableDetails`, `MenuPickerDialog`, `WaiterTableSheet`):** add/edit/remove lines, modifiers/notes, send to kitchen, kitchen line status indicators, waiter sheet for quick service, settle/advance/reopen.
- **Reservations panel (`ReservationsPanel`):** list/upcoming, create/update, assign table, check in, seat, complete, cancel; uses `tables` feature and reservation permissions.
- **Waiter sheet/CSS:** `WaiterTableSheet.tsx` and `waiter.css` provide compact touch-friendly waiter operation view.
- **Data:** `useTablesData` + `tablesApi.ts` wrap IPC; `sampleData.ts` supports demo fallback; snapshot uses recent history cap, detail reads `readOrder`.

#### Products / Menu (`src/features/products/`)

- DB-backed catalog with category sidebar (dynamic DB categories), search and filters, product cards/table listing with availability, sold-out, price, SKU, category and image.
- **Add/Edit dialog (`AddMenuItemDialog.tsx`):**
  - Name, category (DB dropdown), description, price in LKR with quick presets `250/500/750/1000/1500/2000/2500/3000`, cost, SKU/item code with opt-in auto-code toggle (`autoCode: true`), tags/badge, station, availability/tracked stock, image selection, preview before save.
  - Manual code validation preserves `'Item code is required.'`; auto-code preview uses `productCode.ts` prefix logic and server resolves uniqueness.
- **Image picker (`ImagePickerDialog.tsx`):** search Openverse-only results (license `by,by-sa,cc0,pdm`, mature off), grid preview with creator/license/source attribution, pick → main-process fetch to offline-local image, or upload local file; credits/source shown; preview before applying.
- **Other actions:** archive/restore, mark sold out (policy/permission `menu.markSoldOut`), price override for head-office items (policy `menu.overridePrices`), local item creation/edit gated by `menu.addLocalItems`/`menu.editLocalItems`; lock badges from `usePolicies`. Uses IPCs `menu:*`; UI refreshes POS catalog.

#### Inventory (`src/features/inventory/`)

- Stats (total items, low stock, stock value), search/category filter, list with SKU/unit/stock/reorder level, adjust stock, add/edit/remove item. DB via `inventory:*` IPC; preview endpoint for unauthenticated/demo reads.

#### Staff (`src/features/staff/`)

- Tabs for Staff, Positions, Availability.
- Staff CRUD (name, email, phone, position, branch, active), positions CRUD, weekly availability slots (day, start/end) CRUD. Uses `staff:*` IPC; preview endpoints for demo. Note: `staff` directory is separate from system `users`/employees.

#### Customers (`src/features/customers/`)

- Stats, search, customer list/detail with contact info, order count/last order, recent orders and reservations, add/edit/delete customer modal. Uses `customers:*` IPC and `CustomerRecord.orderCount`/`lastOrderAt` totals.

#### Employees / Users (`src/features/employees/`)

- User account administration: list/search, create/edit user (username, full name, email, phone, employee id, employment status, branch, role keys), reset password, activate/deactivate; role assignment respects hierarchy. Uses `auth:*` and `rbac:assignableRoles`.

#### Roles (`src/features/roles/`)

- Role list with system/custom distinction and active status; create/duplicate/edit/delete/activate custom roles; permission catalog grouped by module with checkboxes; user list per role. System roles read-only (duplicate to customize). Uses `rbac:*` IPC.

#### Kitchen (`src/features/kitchen/`)

- Full-screen KDS with columns New / Preparing / Ready; polls `kitchen:board` every 2 seconds.
- Ticket cards show table/order, items/modifiers, timers with warn/late thresholds from settings (`kitchen.warnMinutes=5`, `kitchen.lateMinutes=15`), allergy badges, notes.
- New ticket beep; advancing tickets via `kitchen:advance`; 10-second undo window; long-press item/action to mark sold out (`menu:setSoldOut` gated by policy/permission); only users with kitchen view/update status see it; never idle-locks.

#### Reports (`src/features/reports/`)

- Users without `reports.viewBranch` or `reports.viewAll` see a "My shift" placeholder rather than business analytics.
- Business reports derive from the table orders snapshot; fall back to demo data if empty. Export/report permission keys exist; UI tab structure in `ReportsPage.tsx`.

#### Delivery Orders (`src/features/delivery/`)

- Route `/delivery-orders` gated by `delivery_platforms` and `delivery_platforms.view`. `DeliveryOrdersDashboard` is a placeholder saying "coming soon"; not in main sidebar groups. Backend delivery IPC/webhook pieces exist but UI is unfinished.

#### Settings (`src/features/settings/`)

Sub-panels/components:

- `SettingsPage` + `settings-fields.ts` / `SettingsField`: grouped settings forms for restaurant/branch/terminal, localization, billing tax/service/cash rounding, KDS, printer, security/idle lock, backup location. Billing fields show head-office lock when `billing.overrideRates` is off and branch is connected.
- `AdminFeatures`: feature toggle list with CORE/dependency hints and one-click preset application (`features:list`, `features:set`, `features:applyPreset`, `features:listPresets`).
- `AdminUsers`/user management links, `AdminDevices`: create pairing codes (8-digit, 15-min), list/revoke devices.
- `AdminBackups`: create/list/restore backups from configured folder.
- `AdminAudit`: audit log list with action/module/actor/ref before/after.
- `AdminPinAccount`: set/change manager PIN used for unlock/authorization; `security.pinLoginUserId`.
- `SyncConnect`: server URL + connect code to connect, status, enable/disable, disconnect, sync now/check connection; reflects sync/applied events and device status.

#### Hidden / future screens

- `ComingSoonPage` renders for routes/items marked `implemented: false`: takeaway, categories, suppliers, sales, payments, branches, approvals, feature-access.
- `AttendancePage` exists in `src/features/attendance/` but is not in routes or navigation.

---

## 13. Cross-Cutting Feature Behavior

### Billing and payments

- `electron/shared/billing.ts` is the single pricing engine shared by renderer and services.
- `computeTotals(lines, rates)`:
  1. `subtotal = Σ unitPriceCents × quantity` (integer cents).
  2. `serviceCharge = serviceChargeEnabled ? round(subtotal × rate / 100) : 0`.
  3. `tax = taxEnabled ? round(subtotal × rate / 100) : 0` (also on subtotal, not on subtotal+service).
  4. `discount = min(loyalty + explicit discountCents, subtotal + service + tax)` (never negative bill).
  5. `total = applyCashRounding(subtotal + service + tax − discount, mode)`; rounding in whole rupees: up = ceil to 100 cents, down = floor, nearest = round.
- `ratesFromSettings(settings)` maps stored settings to rates; missing/invalid values default to 0/none.
- POS and table-order services recompute totals server-side and use `totalsMatch` to validate client-submitted totals.
- Payment methods in UI: cash, Lanka QR, card. `tenderedAmount`/`changeAmount` stored in cents. Receipts show stored breakdown.

### Barcode / QR / numbering

- Receipt/order numbers: `BR1-TERM-01-000001` format from branch/terminal settings and `counters` table; per kind (`receipt`/`table_order`) counters increment atomically.
- POS sale barcodes: `BILL-YYYYMMDD-...` generated and stored on `pos_sales.barcode` and `bill_barcodes`. QR/barcode scanning in POS resolves bills/sales; `qr-encode`/`qr-decode` utilities handle image data.

### Tables and order lifecycle

- Table statuses include `available`, `occupied`, `reserved`, `cleaning` (plus active flags). Actions update status and `table_activity`.
- Opening an order binds table/customer/reservation; lines add product name/price/quantity/modifier/image and station; sending to kitchen sets `sent_at`/kitchen status.
- Kitchen line statuses progress through `new` → `sent` → `preparing` → `ready` → `served` (or `cancelled`); permissions split between `kitchen.updateStatus` and `tables.operate`/`payments.take`.
- Orders can be split (`bill_splits`/`bill_split_lines`, equal/custom/line-item modes), merged (`table_merges`/`table_merge_members`), transferred between tables, settled, advanced to completed, or reopened (`billing.reopen`).
- Cancelling lines/orders requires appropriate permissions (`orders.cancelSent`, tables operate/manage) and records reasons/activity.

### Refunds

- `refund-service.ts` creates a refund against a POS sale or table order with amount, payment method, reason, creator; permissions checked (`refunds.issue`; approval key `refunds.approve` exists in catalog). Refund list filterable by sale/order. Audited.

### Delivery integrations

- Delivery tables/fields exist: `delivery_webhook_events`, `table_orders.platform`/`external_order_id`/platform totals/fees/payment fields.
- IPC handlers support platform list, receiving orders (idempotent by platform + external id; creates delivery order with `DEL-...` order no), accept (new → preparing + kiosk ticket response), reject, incoming list, per-platform list, update status, KDS ticket payload, and Uber Eats webhook signature verification.
- UI Delivery Orders page is a placeholder; `delivery_platforms` seeded off. Renderer exposure of some handlers is limited (see section 5 notes).

### Operations snapshot

- `operations:snapshot` (permission `operations.view`) returns live operational data for dashboard: table/order/kitchen/cash summary as implemented in `operations-service.ts`; dashboard hydrates its live operations board from it.

### Backups

- Create: `backup:create` (permission `backup.create`) calls SQLite online `backup()` into configured `system.backupLocation` or `userData/backups`, validates `PRAGMA integrity_check` + migration count, records `backup_history` and audit.
- List: `backup:list` returns history.
- Restore: `backup:restore` (permission `backup.restore`) only accepts files directly in the backup directory; validates before replacing live DB, closes DB, keeps `.pre-restore` copy, swaps file, removes WAL/SHM, reopens, runs migrations/seeds, validates; audits. The backup service enforces `backup.create`/`backup.restore`; the `backup` feature definition exists as an OPTIONAL feature (seeded off and enabled by presets such as `chain`/`hotel_restaurant`) for feature-level gating in the UI/policy model.

### Device pairing

- Manager creates an 8-digit one-time code (15-minute TTL, hashed) for a named device via `devices:createPairingCode`; new device redeems via unauthenticated `devices:pair`; manager can list/revoke devices. `device`/`sync` status shown in top bar.

### Menu image picker and offline images

- **Search:** Openverse API only, commercial-use/modification licenses `by`, `by-sa`, `cc0`, `pdm`, `mature=false`, page size 16, max query 80 chars, 15s timeout, user agent `LankaServe-RMS/1.0 (menu image picker)`.
- **Fetch:** main process resolves/fetches URL with DNS/IP validation (SSRF guard), max 4 redirects, timeout, max 2 MB, allowed MIME png/jpeg/webp/gif, returns base64 data URL + mime + bytes.
- **Storage:** selected image is saved locally with product; bundled demo images live under `src/assets/food/` with attribution in `CREDITS.md`. Runtime menu display uses local/bundled assets, never hotlinks remote images, so menus render offline.

### Demo/sample behavior guards

- Renderer screens may fall back to sample data (`src/features/pos/data/sampleData.ts`, `src/features/tables/data/sampleData.ts`, dashboard demo data) when DB lists are empty or in browser mock mode; these are visibly demo/sample and not persisted.
- Menu sample items/images exist only in `database/seeds-demo/003_menu_demo_seed.sql` and renderer demo data; production seeds never insert menu samples.

---

## 14. Demo Mode, Browser Mock and Current Limitations

### Three ways to run

1. **`npm run dev` (browser):** renderer only, `browserMock` in localStorage. Good for UI iteration. Simulates auth/demo users and most APIs, but sync/image search/network features are restricted/mocked; no Electron printing.
2. **`npm run electron:dev`:** real Electron app against `restaurant_pos.db`; migrations + production seeds only (plus demo seeds only when unpackaged? `includeDemo` is `!app.isPackaged`, so in dev unpackaged, demo seeds may be applied — demo data gated so it is skipped if production rows exist; see `electron/database/index.ts`). Use `--demo` for the isolated demo DB and forced demo accounts.
3. **`npm run dev:demo` / `electron ... --demo`:** uses `restaurant_pos.demo.db`, demo seeds, and `seedDemoAccounts({ force: true })`. Intended for exploring sample tables/menu/orders and demo logins.

### Known limitations / incomplete surfaces

- `delivery_platforms` feature is CORE but seeded disabled; Delivery Orders route is a placeholder and absent from nav.
- `AttendancePage` exists but is not wired into routes/navigation; `employees`/`employee_attendance` have schema but no full IPC/service UI (Employees screen manages system users, not HR attendance).
- Hidden navigation entries (`takeaway`, `categories`, `suppliers`, `sales`, `payments`, `branches`, `approvals`, `feature-access`) are marked unimplemented; some have schema/service pieces (e.g., suppliers permission, branches service) but no finished screens.
- Dashboard analytics/payment/top-item/recent-transaction widgets use demo data; only operations board/snapshot is live. Reports fall back to demo data when orders are empty.
- `ReportsPage` "My shift" is a placeholder for users lacking `reports.viewBranch`/`reports.viewAll`.
- Cloud server and admin console are implemented but not deployed automatically; senior review/owner approval required before production use (see `server/README.md`).
- `npm run test:ipc` launches a hidden Electron window and can stall in headless environments without an interactive desktop; in that case rely on service tests plus `npx tsc -b`, `npm run electron:compile`, and lint, and mention the IPC smoke limitation.
- UI QA scripts (`test:tables:ui`, `test:settings:ui`) always exit 0 even on failure; inspect their printed output.

---

## 15. Testing and Verification

### Typical verification sequence before finishing work

```bash
npx tsc -b                 # renderer type-check
npm run electron:compile   # main/preload type-check + emit
npm run lint -- --deny-warnings
npm test                   # vitest unit tests
# plus the relevant service suite(s), e.g.:
npm run test:products
```

Rule reminder: run production builds (`npm run build`, `npm run electron:build`) only from `main` after `git switch main && git pull --ff-only`; on feature branches use `npx tsc -b` and `npm run electron:compile`.

### Service test scripts (`scripts/test/`)

- `run-foundation-test.cjs` → auth, RBAC, features, settings, audit, backup
- `run-tables-test.cjs` / `run-tables-order-lines-test.cjs` → tables/reservations/orders/splits
- `run-pos-sales-test.cjs` → POS sales/billing/validation
- `run-inventory-test.cjs`, `run-staff-test.cjs`, `run-sync-test.cjs`, `run-settings-test.cjs`, `run-access-test.cjs`, `run-product-test.cjs`, `run-rbac-test.cjs`, `run-phase3-test.cjs`, `run-demo-accounts-test.cjs`
- `settings-test.cjs`, `tables-service-test.cjs`, `staff-test.cjs`, `sync-test.cjs`, `access-test.cjs`, `product-test.cjs`, `rbac-test.cjs`, `phase3-test.cjs`, `branch-test.cjs`, `qr-test.cjs`, `time-format-test.cjs` (supporting scripts)
- `ipc-smoke.cjs` → end-to-end IPC through hidden window
- `tables-ui-qa.cjs`, `settings-ui-qa.cjs` → UI QA; read output because exit code is 0 even on failure

### Vitest unit tests (`tests/`)

- `tests/billing.test.ts` — shared billing calculations
- `tests/access.test.ts` — access profiles/routes
- `tests/kds-model.test.ts` — KDS transitions/model
- `tests/table-status.test.ts` — table status helpers

### Test database behavior

Service tests generally create temp SQLite DBs, run migrations/seeds via compiled `dist-electron`, exercise services, assert rows/results, and delete temp files. Because native `better-sqlite3` must match Electron, use the `run-*-test.cjs` wrappers (which set Electron-as-Node), not plain `node` on Electron-built modules.

---

## 16. Repository Rules and Change Checklists

Mandatory rules from `RULES.md` and `CLAUDE.md`:

1. **Offline first:** no screen, sale, or sign-in may wait on the network; write local DB first; cloud sync is background and retry-safe/idempotent.
2. **Builds from `main` only:** `npm run build` / `electron:build` after switching to and updating `main`. On feature branches use `npx tsc -b` and `npm run electron:compile` only.
3. **Lint zero errors/zero warnings:** run `npm run lint -- --deny-warnings`; fix causes, never disable rules/comments.
4. **Best implementation / React 19:** look for existing codebase patterns, built-in React 19/platform features, then installed dependencies. Derive during render rather than syncing state with effects; consider `useSyncExternalStore`, `useActionState`/`useTransition`, `useOptimistic`, `useDeferredValue`, `useEffectEvent`; avoid unnecessary abstractions.
5. **Algorithms:** best Big-O; use Map/Set for repeated lookups; never `find`/`includes` inside a loop; let SQLite filter/join/sort/aggregate with indexes; no queries in loops.
6. **Code search:** repository rule says use `graphify` / `semble` for code search and relationships; fallback to grep only after they fail. Run `graphify update .` after changing code.
7. **Migrations/seeds:** add new files; never edit applied ones. Seeds use `INSERT OR IGNORE` and must be safe on existing DBs.
8. **SQLite access:** main process only, through `sqliteAdapter`.
9. **IPC safety:** args are `unknown` and validated in main; error contract via `handleIpc`/`handleIpcAsync`; `AppError` for user-visible messages; all IPC changes update all five/six touchpoints listed in section 5.
10. **Permissions, features, policies, audit in main:** `requirePermission`/`requireAnyPermission`; `assertFeatureWritable()` on feature-flagged writes; `assertPolicy()` where head office controls; `recordAudit()` on mutations.
11. **Dates:** append `Z` to SQLite `datetime('now')` strings when parsing in renderer.
12. **Money:** keep integer cents in DB, convert at boundary with `money.ts`; billing logic lives in `electron/shared/billing.ts`.
13. **Tables snapshot:** includes only open orders plus recent history (`RECENT_ORDERS`); use `readOrder(id)` for a specific order and Customer totals for counts/last order.
14. **Renderer shell:** new screen needs `navigation.ts` entries (nav item, `ROUTE_PATHS`, `resolveRoute`, `pathForView`) and `AppShell.tsx` route + permission/feature gate.
15. **No unnecessary changes:** preserve existing behavior/tests; do not commit/push without explicit user request; leave unrelated uncommitted work alone.

### Checklist: adding an IPC method

- [ ] Implement/validate in the domain service (actor permission, policy/feature gates, audit, SQL via adapter).
- [ ] Register in `electron/ipc/index.ts` or `tables-handlers.ts` with `handleIpc`/`handleIpcAsync` and unknown validation.
- [ ] Expose in `electron/preload/index.ts`.
- [ ] Add types in `src/types/electron-api.d.ts`.
- [ ] Implement in `src/services/browserMock.ts`.
- [ ] Use through `getElectronApi()` + `unwrap()` in renderer; add tests.

### Checklist: adding/changing DB schema or data

- [ ] Add a new numbered migration in `database/migrations/` (not edit old ones).
- [ ] Add a new seed in `database/seeds/` or `database/seeds-demo/` as appropriate; production seeds must not include demo/sample menu data.
- [ ] Update affected applications/services, types, tests.
- [ ] If synced, add/update table sync spec/triggers and server allowlist/payload handling.
- [ ] Verify against fresh DB and existing DB upgrade path.

### Checklist: adding a screen

- [ ] Add feature/route in `src/features/shell/navigation.ts` (`AppView`, nav item, path helpers) and `AppShell.tsx` (lazy import, permission/feature gate, `<Route>`).
- [ ] Add access mapping if new permissions/views are needed (`src/features/auth/access.ts`, `navigation.ts`).
- [ ] Add IPC/service/browser mock if data is new.
- [ ] Add RBAC permission seed/migration if a new permission is needed; grant to appropriate roles.
- [ ] Add UI QA or unit tests as appropriate.

---

## 17. Cloud Sync Server and Head-Office Admin

Separate deployable subsystem under `server/` and `admin/`. **Not automatically deployed; senior review and owner approval required before production use.** See `server/README.md` for Docker/local setup and safety notes.

### Server stack and runtime

- Node >= 22.18, Fastify 5, PostgreSQL via `pg`, TypeScript + `tsx`.
- `server/src/server.ts` builds Fastify with body limit 5 MB, decorates `app.db` (`pg` Pool, max 10), registers health, admin, sync routes and static admin serving.
- Entry `server/src/index.ts`: `PORT` default 3000, `HOST` default 0.0.0.0.
- DB URL from `DATABASE_URL`; migrations `server/migrations/001_sync_schema.sql`, `002_phase3_admin.sql` via `npm run migrate`.
- Scripts: create branch/connect code, revoke token, create admin owner.
- `server/src/auth.ts`: branch bearer token generation/hash (SHA-256), `requireBranch`, `ensureAuthTables`; raw tokens never stored; branch identity resolved server-side from token; connect code single-use 24h.
- `server/src/admin-auth.ts`: admin sessions in Postgres; cookie `HttpOnly; Secure; SameSite=Strict`; only SHA-256 token hash stored; login limited 5 failures per username per 15 minutes; every admin change written to `admin_audit_logs`.
- `server/src/policies.ts`: same 7 policy keys and defaults; `isUploadAllowed` controls branch uploads for local menu/staff/features and billing overrides.
- `server/src/sync-payloads.ts`: branch state payload builders and emitters for categories/products/users/head-office.

### Server routes

| Area | Method and path | Purpose |
| --- | --- | --- |
| Health | `GET /health` | `SELECT 1` DB check; `{ ok: true }` or 503 |
| Branch connect | `POST /v1/branches/connect` | Exchange one-time branch code for 32-byte bearer token |
| Sync | `GET /v1/sync/pull` | Pull head-office changes with cursor/pagination; branch resolved from token; passing another branch id → 403 |
| Sync | `POST /v1/sync/push` | Idempotent batch ingest keyed by `batchId`; validates entries/allowed tables/policies |
| Admin auth | `GET /v1/admin/auth/me` | Current admin session user |
| Admin auth | `POST /v1/admin/auth/login` | Admin login, sets cookie session |
| Admin auth | `POST /v1/admin/auth/logout` | Admin logout |
| Admin branches | `GET /v1/admin/branches`, `POST /v1/admin/branches` | List/create branches |
| Admin branches | `POST /v1/admin/branches/:id/connect-code` | Generate branch connect code |
| Admin branches | `POST /v1/admin/branches/:id/revoke` | Revoke branch token |
| Admin menu categories | `GET/POST /v1/admin/menu/categories`, `PUT /v1/admin/menu/categories/:uid`, `POST .../:uid/archive` | Head-office menu categories |
| Admin menu products | `GET/POST /v1/admin/menu/products`, `PUT /v1/admin/menu/products/:uid`, `POST .../:uid/archive` | Head-office products (prices, images, metadata, archive) |
| Admin settings | `GET/PUT /v1/admin/settings` | Head-office defaults (tax/rounding/billing) |
| Admin policies | `GET /v1/admin/policies` | List policies/defaults |
| Admin policies | `PUT /v1/admin/policy-defaults/:key` | Update default for a policy |
| Admin policies | `PUT /v1/admin/branches/:branchId/policies/:key` | Override policy for a branch |
| Admin features | `GET /v1/admin/features` | Feature definitions and branch state |
| Admin features | `PUT /v1/admin/features/:branchId` | Set branch feature flags |
| Admin staff | `GET/POST /v1/admin/staff`, `PUT /v1/admin/staff/:uid` | Manage head-office staff/accounts pushed to branches |
| Admin reports | reports routes including duplicate receipts and summary | Head-office reporting views |
| Admin audit | `GET /v1/admin/audit` | Admin audit log |
| Static admin | `/admin/*` | Serves built `admin/dist` or `ADMIN_DIST` |

Exact request/response schemas live in `server/src/routes/admin.ts`, `server/src/routes/sync.ts` and `admin/src/api.ts`.

### Sync protocol details

- **Allowed push tables (client → server):** `audit_logs`, `bill_split_lines`, `bill_splits`, `branch_product_state`, `customers`, `dining_tables`, `inventory_items`, `order_lines`, `pos_sale_lines`, `pos_sales`, `product_categories`, `products`, `reservations`, `table_activity`, `table_merge_members`, `table_merges`, `table_orders`, `users`, `waiter_sections`, `zones`.
- **Client batch limits:** 500 outbox rows or 4 MB payload; scheduler interval 15s; exponential backoff capped at 5 min; pull page 200 rows, max 500 pull pages per cycle.
- **Idempotency:** `batchId` deduplicates push batches; webhook/order receive also deduplicates by platform + external order id.
- **Policy enforcement on server:** branch uploads restricted by policies. Examples: local menu creation requires `menu.addLocalItems`; edits to local items require `menu.editLocalItems`; price override for head-office items requires `menu.overridePrices`; local staff management requires `staff.manageLocal`; branch feature changes require `features.manageLocal`; billing rate overrides require `billing.overrideRates`.
- **Pull effects in branch:** head-office categories/products/user records/settings/policies/features are applied locally; policies replace `branch_policies` through `replacePoliciesFromSync`; pricing/settings override local edits when policy is off; renderer is notified via `sync:applied`.
- **Token storage on branch:** connection metadata in `sync_connection`; branch token encrypted with Electron `safeStorage` when available (file under userData) and cleared on disconnect; status covers `connected`, `disconnected`, `checking`, `not-configured`.
- **Security:** branch identity never trusted from request body; tokens/codes hashed at rest on server; raw values shown once.

### Admin console (`admin/`)

React 19 + Vite (base `/admin/`, dev port 5174 proxying `/v1` to `localhost:3000`). Built files served by server. Sections (tabs in `admin/src/App.tsx`):

| Tab | Page | Function |
| --- | --- | --- |
| Branches | `BranchesPage` | List/create branches, generate connect codes, revoke tokens, view branch status |
| Menu | `MenuPage` | Head-office categories and products: create/edit/archive, prices, images, tax/station metadata |
| Tax & rounding | `SettingsPage` | Head-office default settings (tax, service charge, cash rounding, etc.) |
| Permissions | `PoliciesPage` | Head-office policy defaults and per-branch overrides |
| Staff | `StaffPage` | Head-office staff accounts/records pushed to branches |
| Reports | `ReportsPage` | Head-office reports including duplicate receipts and summary |

Sign-in uses the admin cookie session. API wrapper in `admin/src/api.ts`.

### Runtime environment and safety

- `config/env.example` documents local env values: `UBER_EATS_WEBHOOK_SECRET` (required for Uber Eats webhook verification; fails closed when missing), optional `DATABASE_PATH`.
- Server code uses `DATABASE_URL`; Postgres password/DOMAIN documented for Docker Compose. Do not commit `.env`.
- Backups/restore, EC2 deployment, S3, Docker Compose and admin setup are documented in `server/README.md`; creating paid AWS resources requires owner approval and senior review.

---

## 18. Glossary, Existing Docs and Agent Quick Index

### Glossary

- **RMS:** Restaurant Management System.
- **POS:** Point of Sale.
- **KDS / KOT:** Kitchen Display System / Kitchen Order Ticket.
- **RBAC:** Role-Based Access Control.
- **Branch:** A physical restaurant location; the local install is a branch that may connect to head office.
- **Head office:** Cloud server/admin side that publishes menu, settings, policies, features and staff to branches.
- **Policy:** Head-office permission switch controlling whether a branch may do something locally (7 keys).
- **Feature:** Application capability flag; CORE features always on, OPTIONAL features toggleable by preset/branch/head office (30 definitions).
- **Actor context:** `{ userId, fullName, roles, permissions, branchIds, ... }` used by services for permission/branch checks.
- **Cents:** Integer money stored in SQLite (`price_cents`, `total_cents`, …); IPC/renderer use rupees.
- **UID:** Hex row identifier used by sync/outbox on synced tables.
- **Outbox:** `sync_outbox` pending local changes awaiting upload.
- **Pull cursor:** Sync cursor in `sync_state` tracking pulled head-office changes.
- **Branch policy/feature override:** Local branch-level rows (`branch_policies`, `branch_features`) populated from head office.
- **Demo DB:** `restaurant_pos.demo.db` used with `--demo`, with demo seeds and demo accounts.
- **Browser mock:** `src/services/browserMock.ts`; localStorage-backed `ElectronApi` used by `npm run dev`.

### Existing documentation map

- `README.md` — short project description.
- `CLAUDE.md` — agent/developer quick guidance (architecture, commands, rules summary).
- `RULES.md` — mandatory repo rules (offline first, builds from main, lint, React/algorithm search rules).
- `docs/architecture/architecture.md` — architecture overview (may predate tables/products/POS work).
- `docs/database/database.md` — database notes.
- `docs/security/security.md` — security design.
- `docs/offline-sync/README.md`, `1-foundation.md`, `1.2-seed-split-notes.md`, `1.11-security-review.md`, `2-cloud-and-upload.md`, `3-menu-and-head-office.md`, `4-tablets.md` — offline-first sync/cloud design.
- `docs/performance-review.md`, `docs/security-audit-findings.md`, `docs/feedback/react-review-feedback.md` — reviews/feedback.
- `server/README.md` — run/deploy/security notes for cloud server and admin console.

### Agent quick index: where to change what

| Task | Primary files |
| --- | --- |
| Add/modify IPC method | `electron/services/*`, `electron/ipc/index.ts` or `tables-handlers.ts`, `electron/preload/index.ts`, `src/types/electron-api.d.ts`, `src/services/browserMock.ts` |
| Auth/login/PIN/session | `electron/services/auth-service.ts`, `electron/ipc/index.ts`, `src/hooks/useAuth.ts`, `src/features/auth/*` |
| Roles/permissions | `electron/services/rbac-service.ts`, seeds/migrations, `src/features/roles/*`, `src/features/auth/access.ts` |
| Feature flags/presets | `electron/services/feature-service.ts`, `src/features/settings/AdminFeatures.tsx`, `src/hooks/useFeatureFlags.ts` |
| Head-office policies | `electron/services/policy-service.ts`, `branch_policies` sync, `src/hooks/usePolicies.ts`, settings/menu UI |
| Settings | `electron/services/settings-service.ts`, `src/features/settings/*`, `src/features/shell/hooks/useAppSettings.ts` |
| Billing math | `electron/shared/billing.ts`, `electron/services/billing-service.ts`, tests/billing.test.ts |
| POS sale backend | `electron/services/pos-sales-service.ts`, products lookup in `products-service.ts`, migration `006/007/012` |
| POS UI | `src/features/pos/*`, `useProductCatalog.ts`, `usePosOrder.ts`, `sampleData.ts` |
| Tables/floor/reservations/orders | `electron/services/tables-*`, `reservations-service.ts`, `table-orders-service.ts`, `electron/ipc/tables-handlers.ts`, `src/features/tables/*` |
| Kitchen/KDS | `electron/services/kitchen-service.ts`, `src/features/kitchen/*`, `src/features/pos` kitchen ticket flow |
| Menu/products | `electron/services/products-service.ts`, `menu-image-service.ts`, migration `005/021/027/028`, `src/features/products/*`, `src/assets/food/*` |
| Orders screen | `src/features/orders/*` (uses `pos:listSales` + tables snapshot) |
| Dashboard/operations | `electron/services/operations-service.ts`, `src/features/dashboard/*` |
| Inventory/staff/customers | `electron/services/inventory-service.ts`, `staff-service.ts`, `customers-service.ts`, matching `src/features/*` pages |
| Reports | `src/features/reports/ReportsPage.tsx` (plus server admin reports) |
| Refunds | `electron/services/refund-service.ts`, migration `031`, orders UI |
| Backups/audit/devices | `backup-service.ts`, `audit-service.ts`, `device-service.ts`, `src/features/settings/Admin*` |
| Sync client | `electron/services/sync-service.ts`, migrations `018/019/023`, `src/features/settings/SyncConnect.tsx`, `src/hooks/useSyncStatus`/shell hook |
| Cloud server/sync | `server/src/routes/sync.ts`, `server/src/auth.ts`, `server/src/policies.ts`, `server/src/sync-payloads.ts` |
| Cloud admin APIs/UI | `server/src/routes/admin.ts`, `server/src/admin-auth.ts`, `admin/src/*` |
| Database schema/migrations | `database/migrations/*` (new files only) |
| Production/demo seeds | `database/seeds/*`, `database/seeds-demo/*` |
| Shell routes/navigation | `src/features/shell/navigation.ts`, `src/features/shell/AppShell.tsx`, `src/features/auth/access.ts` |
| Theme/global design | `src/index.css`, `src/App.css`, `src/theme/theme.ts`, `src/features/shell/shell.css` |
| Tests | `scripts/test/*`, `tests/*`, `package.json` scripts |

### Quick sanity questions for an agent

- Is this write offline-safe and local first? (Must be yes.)
- Did I check main-process permission, feature writability and policy gates? (Must be yes.)
- Did I validate unknown IPC args and preserve the `{ ok, data | error, code }` shape? (Must be yes.)
- Did I update service + IPC + preload + renderer types + browser mock for API changes? (Must be yes.)
- Did I add a new migration/seed instead of editing applied files? (Must be yes.)
- Did I keep money in cents in DB and use shared billing/rates from settings? (Must be yes.)
- Did I avoid demo data in production seeds/production installs? (Must be yes.)
- Did I run `npx tsc -b`, `npm run electron:compile`, `npm run lint -- --deny-warnings`, and relevant tests? (Must be yes.)
- Did I avoid committing/pushing unless explicitly asked? (Must be yes.)
