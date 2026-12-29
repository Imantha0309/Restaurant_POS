# Target Multi-Device Architecture

Step 1 prepares clean platform and communication boundaries **without implementing Step 2**. The desktop app remains an Electron + SQLite POS/KDS; no app rebuild, Electron replacement, Capacitor integration, Bluetooth, local server, WebSocket network or LAN sync engine is added in Step 1.

## 1. Target topology (Step 2+ vision)

```text
                       Optional head-office cloud (existing, unchanged)
                       Fastify + PostgreSQL + admin/
                                    ▲  branch bearer token
                                    │  existing 20-table outbox sync
 ┌──────────────────────────────────┼────────────────────────────────────────┐
 │ Restaurant local Wi-Fi (offline capable, LAN only)                         │
 │                                  │                                        │
 │  Local restaurant server (Step 2+: initially on a Windows POS/backend      │
 │  device, later movable to a dedicated mini-PC/server — no OS coupling)     │
 │    • Local REST API (HTTP/HTTPS over LAN) with device authentication       │
 │    • Real-time event stream (WebSocket/SSE) for KDS and floor updates      │
 │    • Discovery (mDNS) and conflict-safe mutation log                       │
 │         ▲                    ▲                       ▲                    │
 │         │ REST + WS          │ REST + WS             │ REST + WS          │
 │  Windows POS/KDS       Android waiter tablets   Manager/owner device       │
 │  (Electron, existing)  (Capacitor, future)      (Electron/web, future)     │
 └────────────────────────────────────────────────────────────────────────────┘
```

Key rules:

- **Offline first:** local writes never wait on the LAN or the cloud.
- **Server flexibility:** the local server contract is platform-neutral (`LocalServerEndpoint`, `LocalApiClient`, `RealtimeClient`, `LanSyncTransport`). Running it on Windows first is a deployment choice, not an architectural assumption. A dedicated server device can implement the same contracts later.
- **Cloud separation:** branch-to-head-office sync (`sync-service.ts`, `sync_outbox`, 20 allowed push tables) is untouched and stays independent from restaurant LAN sync. LAN sync must not write to `sync_outbox` or consume head-office policies/tokens.

## 2. Layered design after Step 1

```text
src/ (React renderer)
   │ src/services/ipc.ts → getElectronApi() / unwrap() / usingBrowserMock()
   ▼
electron/preload/index.ts (allowlisted contextBridge API)
   ▼
electron/ipc/index.ts + tables-handlers.ts (validation + requirePermission)
   ▼
electron/services/* (business logic; NO 'electron' imports)
   ├──►electron/platform/contracts.ts (pure TypeScript interfaces)
   │        ▲ implemented by
   │        ├── electron/platform/electron-runtime.ts (Electron main)
   │        └── electron/platform/node-runtime.ts (tests / future headless server)
   ├──►electron/services/database-adapter.ts (DatabaseAdapter → SQLite)
   └──►electron/platform/runtime.ts (setPlatformRuntime / getPlatform DI)
```

### Platform runtime contracts (`electron/platform/contracts.ts`)

| Contract | Responsibility | Electron implementation | Node / future server fallback |
| --- | --- | --- | --- |
| `AppConfig` | app name, mode, platform, demo/packaged flags | from Electron `app` | environment-derived |
| `AppPaths` | data dir, menu images dir, backups dir, DB file | `app.getPath('userData')` | `LANKASERVE_USER_DATA`, `LANKASERVE_MENU_IMAGES`, `os.tmpdir()` |
| `CredentialStore` / `SecretCipher` | named secret files such as `sync-token.bin` | `safeStorage` encrypt when available; plain `0600` fallback | plain `0600` fallback |
| `AppEventSink` | main → renderer events (`sync:applied`) | `BrowserWindow.getAllWindows()` | no-op |
| `ReceiptPrinter` | receipt printing with `ReceiptPrintContext.origin` | invoking `webContents.print(...)` | unavailable result |
| `LocalDatabaseMaintenance` | backup, validation, close/open, migrate+seed | `better-sqlite3` + `electron/database` | same SQLite maintenance |
| `DeviceIdentityProvider` | stable per-installation `deviceUid` from `local_device_identity` | SQLite-backed | SQLite-backed |

All contracts are type-only: `contracts.ts` imports neither Electron nor Node. Business services receive platform capabilities through `getPlatform()`, which the main process registers with `setPlatformRuntime(createElectronPlatformRuntime(...))` before opening the database.

### Communication contracts (types only in Step 1)

| Contract | Intended Step 2+ use |
| --- | --- |
| `LocalServerEndpoint` | `protocol`, `host`, `port` for a LAN host; no Windows assumption |
| `LocalApiClient` | REST requests from waiter/KDS/manager device to the local server |
| `RealtimeClient` / `RealtimeEvent` | WebSocket/SSE subscriptions for KDS ticket changes, table status, sync events |
| `LanSyncTransport` | LAN mutation push/pull with `batchId` idempotency; separate from head-office `sync-service` |

No implementation of these clients, server, mDNS discovery or LAN sync exists in Step 1. They are contracts so Step 2 can add transport adapters without rewriting services.

## 3. Future device identity and authentication model

- `local_device_identity` (migration 037) provides one stable random `device_uid` per installation, with `device_type` (`unknown`, `windows_pos`, `android_tablet`, `windows_kds`, `android_kds`, `server`) and optional `terminal_id` / `display_name`. Local integer primary keys remain authoritative inside SQLite.
- `DeviceIdentityProvider` (`electron/services/device-identity-service.ts`) reads the row; no network call or OS identifier is required.
- Step 2+ device authentication should reuse the existing pairing-code pattern (8-digit one-time hashed code, 15 min expiry, revoke) and issue per-device LAN tokens hashed at rest, scoped by the existing permission catalog. Renderer never stores long-lived LAN secrets; platform credential storage owns them.
- Step 1 does **not** add LAN auth endpoints or sessions.

## 4. Financial integrity rules for future synchronization

These are **required consistency rules for Step 2+**; Step 1 does not implement a LAN sync engine. Any future LAN sync must obey them:

1. **Single source of financial truth.** Local SQLite remains the write-first store. The local restaurant server is the sequencing authority for LAN mutations within a restaurant; head-office cloud sync remains a separate pipeline.
2. **Immutable identity and provenance.** Every financial row carries its stable `uid` (Migration 037 completed UID coverage for all remaining business tables) plus origin device/branch metadata where applicable. Local integer `id` is never used as a cross-device key.
3. **Idempotent writes.** Each LAN mutation has a client-generated `mutationUid` and each batch has a `batchId`. Applying the same mutation twice must produce the same state (unique constraint on `mutationUid`, deduplicated apply log), matching the existing cloud `batchId` approach.
4. **No silent overwrite of money.** `pos_sales`, `pos_sale_lines`, `table_orders`, `order_lines`, `bill_splits`, `bill_split_lines`, `refunds`, `inventory_items` and `branch_product_state` must never be blindly replaced with last-write-wins. Completed payments, totals, tax, rounding and refunds are immutable facts; corrections are separate compensating records.
5. **Backend recomputation.** As today, services recompute subtotal → service charge → tax → discount → cash rounding in integer cents from product prices and policy settings; a tablet must not dictate totals.
6. **Unique document numbers.** Receipt numbers, barcodes and order numbers stay unique per branch/terminal via the existing `counters` table and `numbering.ts`; conflicts must be rejected or re-sequenced before commit, never silently overwritten.
7. **Refund bounds.** A refund must reference exactly one sale or order, be recorded once (`refunds.uid`), and never exceed the remaining refundable amount of the original bill. Duplicate refund mutations must be rejected by idempotency key.
8. **Inventory movements.** Today inventory is a mutable `inventory_items.stock_qty`. Step 2+ should introduce an idempotent movement ledger (`inventory_movements` with `uid`, `mutationUid`, signed delta, source sale/refund/order line) so concurrent POS and waiter/KDS stock changes reconcile deterministically instead of overwriting stock counts.
9. **Monotonic status transitions.** Kitchen/order status transitions (`new → preparing → ready → served/completed`, cancellations) need explicit allowed-transition checks and causal ordering; out-of-order LAN events must not reopen a completed bill or un-issue a paid receipt.
10. **Audit every apply.** Every LAN-applied mutation records `audit_logs` with actor/device uid, before/after JSON and mutation uid. Failed or conflicting applies are visible, never swallowed.
11. **Conflict policy.** Non-financial slots (table layout, display names, sort order) may use deterministic last-writer-wins with `updated_at` + device uid tie-break. Financial rows and completed orders require explicit rejection/compensation, not automatic convergence by overwrite.

## 5. Security principles

- Keep renderer sandboxing (`contextIsolation`, `nodeIntegration: false`, `sandbox: true`) for Electron clients; Capacitor/web clients must call the local REST/WebSocket API, never a local database file.
- All permission checks (`requirePermission`, `requireAnyPermission`, actor-scoped checks) remain in the main process/local server; renderer gating is cosmetic.
- Secrets use platform `CredentialStore` with `SecretCipher` when available; never expose tokens to the renderer.
- Local LAN transport should use device-authenticated requests and, where possible, HTTPS/WSS or network-isolated Wi-Fi; reject unauthenticated mutations and validate all request bodies as `unknown`.
- Existing cloud sync payloads, token format and head-office admin cookies are unchanged.

## 6. Scope boundary: Step 1 vs Step 2

| Delivered in Step 1 | Deferred to Step 2+ |
| --- | --- |
| Platform contracts and Electron/Node runtime DI | Local restaurant server implementation |
| Electron removed from all business services | Android Capacitor shell and UI |
| Migration 037 UIDs + `local_device_identity` | LAN REST/WebSocket/mDNS clients and server |
| Financial integrity and conflict rules documented | LAN sync/outbox engine and mutation ledger |
| Renderer unified on `src/services/ipc.ts` | Device pairing over LAN, LAN token issuance |
| Focused migration, platform and boundary tests | Inventory movement ledger, real-time KDS sync |

See `ARCHITECTURE_GAPS.md` for the prioritized remaining work and `DATABASE_COMPATIBILITY.md` for the exact schema guarantees.
