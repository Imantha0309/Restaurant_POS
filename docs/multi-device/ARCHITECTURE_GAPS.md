# Architecture Gaps and Risks

This inventory lists the gaps found in the Step 1 audit, what Step 1 actually closed, and what remains for Step 2+. Nothing here is a hidden placeholder implementation: deferred items are absent by design and explicitly documented.

## 1. Gaps closed in Step 1

| # | Gap found in audit | Step 1 resolution | Verification |
| --- | --- | --- | --- |
| 1 | `electron/services/products-service.ts` imported `app` from `electron` for menu image directory | `imagesDirectory()` delegates to `getPlatform().paths.menuImagesDir`; Electron/Node fallbacks preserved | `test:products`, `test:platform`, boundary test |
| 2 | `electron/services/sync-service.ts` imported `app`, `safeStorage`, `BrowserWindow` | Token file read/write/remove via `CredentialStore`; `sync:applied` via `AppEventSink`; exact token format and fallbacks preserved | `test:sync`, `test:phase3`, `test:platform` |
| 3 | `backup-service.ts` directly imported concrete DB singleton and `better-sqlite3` | `LocalDatabaseMaintenance` interface; validation returns structured result; service maps to same `AppError` codes | `test:foundation`, `test:settings` |
| 4 | `electron/ipc/index.ts` called `app.getPath('userData')` and printed inline via `event.sender.print` | Platform `paths.backupsDir` and `ReceiptPrinter.printReceipt(input, { origin: event.sender })` with identical print options | `electron:compile`, `test:platform` |
| 5 | `electron/main/index.ts` hardcoded DB path and demo flag logic | Registers `createElectronPlatformRuntime(...)` and uses `paths.databaseFile` / `config.isPackaged` | `electron:compile`, manual startup checks |
| 6 | Renderer accessed `window.electronAPI` directly in `PrintReceiptDialog.tsx` and `TablesPage.tsx` | Uses `getElectronApi()` / `usingBrowserMock()` from `src/services/ipc.ts`; browser print fallback preserved | `npx tsc -b`, boundary test |
| 7 | Ten business tables had no global `uid` | Migration `037_multi_device_readiness.sql` adds UID column, backfill, unique index, insert trigger for all ten | `test:platform` cases 1–2 |
| 8 | No stable local installation identity | `local_device_identity` single-row table + `getLocalDeviceIdentity()` / `DeviceIdentityProvider` | `test:platform` cases 1, 3 |
| 9 | Two stale baseline test expectations | `tests/access.test.ts` and `scripts/test/staff-test.cjs` updated to match intentional behavior | `npm test` 50/50, `test:staff` 9/9 |

## 2. Gaps remaining for Step 2+

| Severity | Gap | Why it matters | Planned direction |
| --- | --- | --- | --- |
| High | No local restaurant server, REST/WebSocket or mDNS implementation | Waiter tablets and KDS cannot connect to a local host yet | Implement a platform-neutral local server using `LocalApiClient`, `RealtimeClient`, `LocalServerEndpoint` contracts; run initially on Windows, movable to dedicated server |
| High | No LAN sync/outbox engine or mutation log | Concurrent POS, tablet and KDS writes need deterministic, idempotent convergence | Add a LAN mutation ledger keyed by `mutationUid`/`batchId`, separate from `sync_outbox` (head-office cloud) |
| High | No inventory movement ledger (`inventory_items.stock_qty` is mutable) | Concurrent sales/refunds/orders could overwrite stock counts | Add idempotent signed movement rows and derive/apply stock delta transactionally |
| High | No LAN device authentication/session issuance | REST/WebSocket endpoints need device identity and least-privilege authorization | Reuse 8-digit one-time hashed pairing codes; issue hashed per-device LAN tokens scoped to RBAC permissions |
| Medium | Delivery handlers in `electron/ipc/index.ts` query `sqliteAdapter` directly | Inconsistent layering: business SQL lives in IPC instead of `electron/services` | Extract to a delivery service in Step 2 with actor validation/audit; do not alter webhook signature behavior |
| Medium | New UID tables intentionally have no cloud sync outbox triggers | Cloud sync push table list stays exactly as before (20 tables) | Step 2 decides which tables (e.g. `refunds`, `employees`) join LAN sync; cloud sync only changes with explicit head-office approval |
| Medium | Printing implementation tied to Electron `webContents` | Android tablet or dedicated server printing needs another adapter | Implement `ReceiptPrinter` for each host; keep `ReceiptPrintContext.origin` optional |
| Medium | Local API/WebSocket clients have contracts only | No transport code, retries, reconnect or LAN discovery yet | Add concrete HTTP/WS clients and mDNS discovery in Step 2 |
| Low | Dashboard analytics, charts and reports use demo/fallback data | Analytics are not yet fully live across all devices | Replace demo fallbacks with persisted queries when multi-device reporting is designed |
| Low | `AttendancePage.tsx` unrouted; `employees`/`employee_attendance` lack full service/UI | HR attendance is schema-only today | Route/finish only when required by the product roadmap |
| Low | Browser mock stores state in `localStorage` | Browser dev mode is not a real multi-device client | Keep as a dev mock; real clients use the local REST API |

## 3. Known risks and required safeguards

1. **Do not mix cloud and LAN queues.** `sync_outbox`, `sync_state`, `sync_connection` and the 60 triggers in `019_sync_outbox_triggers.sql` belong exclusively to branch-to-head-office sync. Reusing them for LAN peers would replay restaurant-local edits to head office and break policy enforcement.
2. **Do not replace integer primary keys.** Existing rows, FK references, backups and services depend on local `INTEGER PRIMARY KEY AUTOINCREMENT` ids. Cross-device identity uses `uid` only.
3. **Never edit applied migrations/seeds.** Migration 037 is additive; future schema changes must be new numbered files (`038_...`).
4. **Financial writes require idempotency and immutability.** See the 11 consistency rules in `TARGET_ARCHITECTURE.md` §4. In particular, a duplicate refund or overwritten completed sale is unacceptable on a shared Wi-Fi network.
5. **Security boundary on the renderer.** Future Android/Capacitor and manager devices must not open SQLite directly; they authenticate to the local server through REST/WebSocket.
6. **Operational testing limits.** `test:ipc` stalls in this headless environment and UI QA scripts exit 0 even on failure; Step 2 must add automated realtime/multi-client integration tests.

## 4. Tooling note

`graphify` and `semble` were unavailable in the Step 1 environment. Code relationship and import searches used `Select-String` / `grep` as the documented fallback. Run `graphify update .` once the tool is available so the search graph stays current.
