# Step 1 Implementation Record

Scope: prepare LankaServe RMS for future multi-device support (Windows Electron POS/KDS, Android Capacitor waiter tablets/KDS, manager/owner devices, local Wi-Fi REST/WebSocket/mDNS) **without implementing Step 2**. No app rebuild, Electron replacement, Capacitor, Bluetooth, local server, LAN sync engine, POS UI redesign, deleted feature, production-data modification or unnecessary package was added.

## 1. Group 1 — repair stale baseline tests

Two baseline failures were investigated against git history and product behavior, then fixed in the tests without changing production behavior:

- `tests/access.test.ts`: `roleLabel` intentionally title-cases unknown keys (added in RBAC commit `86d4442` for friendly custom role display). Updated expectation to `'Mystery Role'` and added `expect(roleLabel('custom_barista')).toBe('Barista')`.
- `scripts/test/staff-test.cjs` case 4: `validateBranch()` intentionally accepts names/codes from the `branches` table, where `'Kandy Branch'` is a seeded branch (`BR3`). Replaced the invalid branch string with `'Unknown Branch'` so the test still verifies `VALIDATION_ERROR` for an unknown branch while leaving blank-email uniqueness checks intact.

No failing test was disabled or silenced. Verification: `npm test` 50/50 passed; `npm run test:staff` 9/9 passed.

## 2. Group 2 — platform contracts and migration 037

New files:

- `database/migrations/037_multi_device_readiness.sql` — additive UIDs for the ten tables missing them plus `local_device_identity` (see `DATABASE_COMPATIBILITY.md`).
- `electron/platform/contracts.ts` — pure TypeScript interfaces: `AppConfig`, `AppMode`, `AppPaths`, `SecretCipher`, `CredentialStore`, `AppEventSink`, `ReceiptPrintContext`, `ReceiptPrinter`, `ReceiptPrintResult`, `BackupFileValidation`, `LocalDatabaseMaintenance`, `DeviceType`, `DeviceIdentity`, `DeviceIdentityProvider`, `PlatformRuntime`, plus types-only future LAN contracts `LocalServerEndpoint`, `LocalApiRequest`, `LocalApiResponse`, `RealtimeEvent`, `RealtimeClient`, `LanSyncTransport`.
- `electron/platform/runtime.ts` — `setPlatformRuntime()` / `getPlatform()` dependency injection; lazy Node fallback if no runtime is registered.
- `electron/platform/node-runtime.ts` — Node/test/future-headless-server fallback.
- `electron/platform/electron-runtime.ts` — Electron main implementation using `app.getPath('userData')`, `safeStorage`, `BrowserWindow` and `webContents.print`.
- `electron/platform/node-paths.ts` — shared fallback path helpers (`LANKASERVE_USER_DATA`, `LANKASERVE_MENU_IMAGES`, `os.tmpdir()`).
- `electron/platform/credential-store.ts` — `createFileCredentialStore(baseDirectory, cipher)` preserving `sync-token.bin` format, `0600` plain fallback, legacy plain read and removal behavior; `unavailableCipher`.
- `electron/platform/receipt-print.ts` — `normalizeReceiptPrintInput()` and `unavailableReceiptPrinter()`.
- `electron/platform/sqlite-maintenance.ts` — `LocalDatabaseMaintenance` over `electron/database/index.ts` and `better-sqlite3` readonly validation.
- `electron/services/device-identity-service.ts` — `getLocalDeviceIdentity()` and `createSqliteDeviceIdentityProvider()`.

Verification after group: `npm run electron:compile`, `test:foundation` 18/18, `test:products` 15/15, `test:tables`, `test:sync` 12/12, `test:pos` 12/12 (all passed).

## 3. Group 3 — remove Electron coupling from services and IPC

Modified files:

| File | Change | Behavior preserved |
| --- | --- | --- |
| `electron/services/products-service.ts` | Removed `import { app } from 'electron'` and `os`; `imagesDirectory()` returns `getPlatform().paths.menuImagesDir` | `userData/menu-images` in Electron; `LANKASERVE_MENU_IMAGES` or temp fallback in Node/tests |
| `electron/services/sync-service.ts` | Removed `electron`, `fs`, `os`, `path` imports; token via `CredentialStore`, `sync:applied` via `AppEventSink` | `sync-token.bin` path, `safeStorage` encryption/plain `0600` fallback, `notifyRenderer` payload `{ at: nowIso() }`, all 20 table specs and batch limits |
| `electron/services/backup-service.ts` | Uses `LocalDatabaseMaintenance` instead of direct DB singleton and `better-sqlite3`; structured validation mapped to `AppError` codes | `NOT_FOUND`, `INVALID_BACKUP`, `VALIDATION_ERROR`, backup contents, pre-restore copy and WAL/SHM cleanup |
| `electron/main/index.ts` | Registers `createElectronPlatformRuntime(...)` before DB init; uses `paths.databaseFile` and `config.isPackaged` | App name, DB path, demo mode, window security settings, sync scheduler |
| `electron/ipc/index.ts` | Removed `app`/`path` imports; `backupDirectory()` uses `paths.backupsDir`; printer uses `getPlatform().printer.printReceipt(input, { origin: event.sender })` | Configured backup location priority, paper width 58/80, height clamp 40–1000, print options and result shape |

Result: **zero** `electron` imports remain in `electron/services/*.ts`.

## 4. Group 4 — renderer bridge cleanup

- `src/features/pos/components/PrintReceiptDialog.tsx`: uses `usingBrowserMock() ? null : getElectronApi().printer` from `src/services/ipc.ts`. Browser demo mode still falls back to `window.print()`.
- `src/features/tables/TablesPage.tsx`: uses `usingBrowserMock()` for demo detection instead of reading `window.electronAPI` directly.

Result: outside `src/services/ipc.ts` (the central bridge), no renderer file references `window.electronAPI`.

## 5. Group 5 — verification suites

New files:

- `scripts/test/platform-test.cjs` and `scripts/test/run-platform-test.cjs` (npm script `test:platform`) — 5 cases covering fresh + legacy migration 037 upgrade, UID backfill/triggers/uniqueness, preserved integer IDs, unchanged cloud triggers/outbox, stable device identity, path/token/printer fallbacks and runtime injection.
- `tests/architecture.test.ts` — Vitest boundary checks: no Electron imports in services, pure contracts, no direct `window.electronAPI` in renderer features, five required docs present.

## 6. Actual verification results (final run)

| Command | Result |
| --- | --- |
| `npx tsc -b` | pass (0 errors) |
| `npm run electron:compile` | pass (CommonJS emit to `dist-electron/`) |
| `npm run lint -- --deny-warnings` | pass (0 errors, 0 warnings) |
| `npm test` (Vitest) | 54/54 passed (50 original + 4 architecture boundary tests) |
| `npm run test:foundation` | 18/18 passed |
| `npm run test:products` | 15/15 passed |
| `npm run test:tables` | passed |
| `npm run test:pos` | 12/12 passed |
| `npm run test:inventory` | 8/8 passed |
| `npm run test:staff` | 9/9 passed |
| `npm run test:sync` | 12/12 passed |
| `npm run test:settings` | 11/11 passed |
| `npm run test:access` | 18/18 passed |
| `npm run test:rbac` | 17/17 passed |
| `npm run test:phase3` | 11/11 passed |
| `npm run test:demo-accounts` | 3/3 passed |
| `npm run test:time` | 6/6 passed |
| `npm run test:platform` (new) | 5/5 passed |
| `npm run build` | **not run** — `RULES.md` restricts production builds to `main` after `git switch main && git pull --ff-only`; current work is on a feature branch |
| `npm run test:ipc` | known headless stall (pre-existing environment limitation) |
| `test:tables:ui`, `test:settings:ui` | not used as pass/fail gates (always exit 0; require interactive desktop) |

## 7. Security and compatibility review

- Renderer sandbox (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) unchanged; preload allowlist unchanged; no new IPC channels or renderer-exposed secrets.
- Main-process permission checks, `AppError` handling, audit logging, feature/policy guards, backup folder confinement, webhook HMAC fail-closed behavior and cloud sync token handling unchanged.
- Migration 037 is additive and preserves all local integer primary keys, records, seeds, cloud sync triggers and payload specs.
- `graphify` / `semble` unavailable; code search used documented `Select-String`/`grep` fallback. `graphify update .` should be run when available.

## 8. Readiness for Step 2

Step 1 is complete: services are Electron-free, platform capabilities are injectable, local installation identity and complete UID coverage exist, future LAN contracts are defined without implementation, and all available tests/builds pass. Remaining work and risks are listed in `ARCHITECTURE_GAPS.md`; financial consistency rules are in `TARGET_ARCHITECTURE.md` §4 and `DATABASE_COMPATIBILITY.md` §6.

**Step 2 has not been started.** Await explicit approval before implementing the local server, LAN REST/WebSocket/mDNS, Android clients or sync engine. Any future decision to add a LAN mutation ledger, modify cloud sync tables, or deploy a dedicated server requires senior/owner review.
