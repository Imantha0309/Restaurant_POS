# Database Compatibility and Migration Safety

## 1. Principle

Step 1 is **strictly additive**. No existing migration or seed file was modified, no table was dropped, no integer primary key was replaced, no row was deleted, and no cloud sync payload format or trigger was changed. Every existing database upgrading from migration 036 receives migration 037 on startup.

## 2. Full UID audit (all 36 prior migrations)

Existing global UID coverage:

- **Migration `010_add_uid.sql`** — 18 tables: `pos_sales`, `pos_sale_lines`, `table_orders`, `order_lines`, `bill_splits`, `bill_split_lines`, `table_merges`, `table_merge_members`, `reservations`, `customers`, `table_activity`, `audit_logs`, `zones`, `dining_tables`, `waiter_sections`, `users`, `product_categories`, `products`.
- **Migration `017_inventory_items.sql`** — `inventory_items.uid`.
- **Inline `uid`** — `positions`, `staff`, `staff_availability`, `branches`; `branch_product_state.uid` is its primary key.
- **Unique indexes and insert triggers** follow the canonical pattern:
  ```sql
  ALTER TABLE <table> ADD COLUMN uid TEXT;
  UPDATE <table> SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_<table>_uid ON <table>(uid);
  CREATE TRIGGER IF NOT EXISTS trg_<table>_uid AFTER INSERT ON <table> WHEN NEW.uid IS NULL
  BEGIN
    UPDATE <table> SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
  END;
  ```

Genuinely missing UID tables (confirmed against all table definitions):

`devices`, `refunds`, `delivery_webhook_events`, `employees`, `employee_attendance`, `product_variants`, `product_option_groups`, `product_option_choices`, `product_recipes`, `bill_barcodes`.

There is **no** standalone `payments` table (payment fields live on `pos_sales` and `table_orders`; `refunds` records reversals) and **no** `inventory_movements` ledger (`inventory_items.stock_qty` is mutable).

## 3. Migration `037_multi_device_readiness.sql`

Applied in filename order after `036_rbac_complete.sql`.

1. Adds `uid TEXT`, backfills existing rows with `lower(hex(randomblob(16)))`, creates `idx_<table>_uid` unique index and `trg_<table>_uid` AFTER INSERT trigger for the ten tables above — using the exact migration 010 pattern.
2. Creates one new table:
   ```sql
   CREATE TABLE IF NOT EXISTS local_device_identity (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     device_uid TEXT NOT NULL UNIQUE,
     terminal_id TEXT,
     display_name TEXT NOT NULL DEFAULT '',
     device_type TEXT NOT NULL DEFAULT 'unknown'
       CHECK (device_type IN ('unknown', 'windows_pos', 'android_tablet', 'windows_kds', 'android_kds', 'server')),
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   INSERT OR IGNORE INTO local_device_identity (id, device_uid, device_type)
   VALUES (1, lower(hex(randomblob(16))), 'unknown');
   ```
3. **Does not** add cloud sync outbox triggers, modify `sync_outbox`, `sync_state`, `sync_connection`, the 20 table specs in `sync-service.ts`, or existing unique constraints/indexes/triggers.

Result: 37 migrations, 50 tables (49 existing + `local_device_identity`), 60 cloud sync triggers unchanged (20 tables × insert/update/delete).

## 4. Compatibility guarantees

| Area | Before Step 1 | After Step 1 |
| --- | --- | --- |
| Local integer IDs | Authoritative for FKs and services | Unchanged |
| Existing row values | Preserved | Preserved; legacy rows without `uid` receive a random 128-bit hex `uid` once |
| Unique indexes / triggers | Migration 010/017 pattern | Same pattern for the ten new tables |
| Cloud sync outbox | 20 push tables, 60 triggers | Identical; zero outbox rows from 037 |
| Seed data | 15 production seeds, 3 demo seeds, `INSERT OR IGNORE`, demo guard | Identical |
| SQLite pragmas | `WAL`, `synchronous=FULL`, `foreign_keys=ON` | Identical |
| Backups / restore | Validated SQLite + `schema_migrations` count; pre-restore copy | Identical behavior via `LocalDatabaseMaintenance` |
| Token file | `<userData>/sync-token.bin`, `safeStorage` when available else plain `0600` | Identical bytes and location via `CredentialStore` |

`electron/services/device-identity-service.ts` exposes `getLocalDeviceIdentity()` and `createSqliteDeviceIdentityProvider()`; it inserts the identity row defensively if a database somehow lacks it, and returns the same stable `deviceUid` for the installation on every call.

## 5. Money and time representation

- All money columns remain integer cents (`*_cents`); IPC converts to/from rupees via `electron/services/money.ts`. Renderer uses `electron/shared/billing.ts`.
- SQLite `datetime('now')` stores UTC without a timezone marker; renderer parsing appends `Z`.
- Billing order remains `subtotal → service charge → tax → discount → cash rounding` with server-side recomputation.

## 6. Financial integrity constraints for future LAN sync (documented, not implemented)

1. Every financial table has a stable `uid`; LAN mutations must additionally carry a unique `mutationUid` and batch `batchId` for idempotent replay.
2. Completed `pos_sales`, `table_orders`, `bill_splits`, `order_lines` and `refunds` are immutable facts; corrections use compensating records, never silent overwrite.
3. Document numbers (`receipt_no`, `barcode`, `order_no`) remain unique via `counters`/`numbering.ts`; conflicts are rejected or re-sequenced before commit.
4. Refunds reference one sale or order, are bounded by the remaining refundable amount, and are deduplicated by uid/idempotency key.
5. A future `inventory_movements` ledger with signed deltas must replace direct cross-device overwrites of `inventory_items.stock_qty`.
6. Order/kitchen status transitions must be monotonic with explicit allowed transitions; out-of-order LAN events may not reopen paid bills.
7. All applied LAN mutations write `audit_logs` with actor/device uid and before/after JSON.
8. Cloud sync (`sync_outbox`, 20 table specs) and LAN sync must use separate queues and never replay each other's mutations.

## 7. Verification performed

`npm run test:platform` (5/5) checks:

1. Fresh database: migration 037 applies; all ten tables have `uid`, unique index and trigger; 60 cloud triggers unchanged; zero outbox rows for the ten tables; exactly one `local_device_identity` row with 32-hex `device_uid`.
2. Legacy upgrade: applies migrations 001–036, inserts pre-037 rows with explicit integer IDs (including refunds, webhooks, employees/attendance, variants/options/recipes, barcodes), then applies migration 037; verifies row counts, original integer IDs, backfilled 32-hex UIDs, new-row trigger UIDs, uniqueness, untouched `pos_sales` data, unchanged cloud triggers and zero new outbox rows.
3. `getLocalDeviceIdentity()` / `DeviceIdentityProvider` stable across calls and matches the database row.
4. Node fallback paths (`LANKASERVE_USER_DATA`, `LANKASERVE_MENU_IMAGES`), `sync-token.bin` plain fallback read/write/remove, printer clamping, event sink no-op and backup validation result.
5. Platform runtime injection and safe headless construction of the Electron runtime.

`npm run test:foundation` (18/18) additionally verifies every synced record UID, trigger-generated UIDs, backup/restore integrity and demo-data guard.
