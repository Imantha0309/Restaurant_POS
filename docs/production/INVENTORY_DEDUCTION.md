# Inventory-Based Automatic Deduction Report

**Branch:** `vertion2.0`. No branch switch, commit, push, merge or production build. All tests ran under Electron's Node against disposable temp databases; no restaurant production database was opened.

## 1. Files modified

| File | Change |
| --- | --- |
| `database/migrations/039_inventory_deduction.sql` | **New additive migration:** scaled integer columns (`stock_qty_milli`, `quantity_milli`), product UID link (`order_lines.product_id`), conversion table (`inventory_unit_conversions`), and append-only `inventory_movements` ledger with 6 movement types and unique indexes enforcing exactly-once deduction and one reversal. |
| `database/seeds/039_inventory_override_seed.sql` | **New seed:** `inventory.override` permission grants for `owner`, `system_admin`, `branch_manager`. |
| `electron/services/inventory-deduction-service.ts` | New service: `deductKitchenLines`, `applyStockMovement`, `restoreDeductedLines`, `listInventoryMovements`, override handling, exactly-one and reversal unique indexes, and ledger primitives inside `sqliteAdapter.transaction`. |
| `electron/services/inventory-service.ts` | `adjustInventoryStock` (supports explicit `movementType`/`reason`), `manualRestoreStock` (requires `inventory.manage` + `inventory.override`, checks `has_reversal` guard), `setUnitConversion` / `removeUnitConversion` / `listUnitConversions`, `listInventoryMovements`, moved migration-trigger backfills for `stock_qty_milli` and `quantity_milli`. |
| `electron/services/products-service.ts` | Persist `quantity_milli` and `unit` on recipes, validate optional conversion units, expose `recipeUnit`. |
| `electron/services/rbac-service.ts` | New permission catalog entry `inventory.override` with owner/system_admin/branch_manager grants. |
| `electron/ipc/index.ts` | New IPC handlers: `inventory:adjust`, `inventory:movements`, `inventory:restore`, `inventory:conversions`, `inventory:conversion:set`, `inventory:conversion:remove`. |
| `electron/ipc/tables-handlers.ts` | Passes optional stock override to `sendToKitchen`. |
| `electron/preload/index.ts` | New inventory renderer invokes: `inventory:adjust`, `inventory:movements`, `inventory:restore`, `inventory:conversions`, `inventory:conversion:set`, `inventory:conversion:remove`. |
| `src/types/electron-api.d.ts` | New renderer API types: `InventoryMovementRecord`, `InventoryUnitConversionRecord`, `InventoryItemInput` fields updated, `inventory` channel with `adjust`, `movements`, `restore`, `conversions`, `setConversion`, `removeConversion`. |
| `src/services/browserMock.ts` | Mock implementations for all new inventory IPC methods (`adjust`, `movements`, `restore`, `conversions`, `setConversion`, `removeConversion`). |
| `src/features/inventory/InventoryPage.tsx` | New detail panel: movement history table with one-click restore, unit-conversion CRUD (add/set/remove), manual restore button (requires `inventory.manage` + `inventory.override`). |
| `src/features/inventory/inventory.css` | New CSS classes for detail panel, conversion form, and restore button. |
| `scripts/test/inventory-deduction-test.cjs` | **New:** 12 disposable-DB test cases covering single/multi product, multi-ingredient, fractional quantities, unit conversion, insufficient stock/override, duplicate sends, cancellation before/after preparation, manual restore (idempotent/refused-twice), rollback, concurrent same-ingredient orders, and refund-by-order-status. |
| `scripts/test/run-inventory-deduction-test.cjs` | **New:** wrapper script that spawns Electron in `ELECTRON_RUN_AS_NODE` mode and runs the deduction test suite. |
| `package.json` | Added `"test:inventory:deduction": "npm run electron:compile && node scripts/test/run-inventory-deduction-test.cjs"`. |
| `electron/services/table-orders-service.ts` | Call `deductKitchenLines` on `sendOrderToKitchen`, restore stock on order cancel/remove when line was `sent`, pass `allowShortage`/`reason` from IPC to `parseStockOverride`, call `restoreDeductedLines` on cancelled/removed sent lines. |
| `electron/services/refund-service.ts` | Refund does **not** restore inventory (per design). |

## 2. Database schema additions

### `inventory_items`
- `stock_qty_milli INTEGER NOT NULL DEFAULT 0` — signed milli-units of current stock. Legacy `stock_qty REAL` stays for compatibility and cloud sync.

### `product_recipes`
- `quantity_milli INTEGER NOT NULL DEFAULT 0` — scaled milli-unit quantity per recipe line.
- `unit TEXT` — base unit for the recipe line (e.g. `'kg'`, `'g'`).

### `order_lines`
- `product_id INTEGER REFERENCES products(id) ON DELETE SET NULL` — nullable link to the menu product supplying the recipe. Custom/legacy lines keep `NULL` and do not trigger deduction.

### `inventory_unit_conversions`
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE`
- `unit TEXT NOT NULL`
- `factor_num INTEGER NOT NULL CHECK (factor_num > 0)` — numerator for conversion to base unit.
- `factor_den INTEGER NOT NULL CHECK (factor_den > 0)` — denominator for conversion to base unit.
- `UNIQUE (inventory_item_id, unit)`

### `inventory_movements` (append-only ledger)
- All 6 movement types enforced via `CHECK`:
  - `SALE_DEDUCTION` — automatic when order line is sent to kitchen.
  - `STOCK_RESTORATION` — automatic when a sent-line is cancelled; manual when authorized.
  - `MANUAL_ADJUSTMENT` — via `adjustInventoryStock` or the editor.
  - `PURCHASE_RECEIVED` — via purchase receipt flow.
  - `WASTE` / `SPOILAGE` — reduction-only movements.
- `quantity_delta_milli INTEGER NOT NULL CHECK (quantity_delta_milli <> 0)` — signed delta (negative = deduction/reduction, positive = restoration/receipt).
- `balance_after_milli INTEGER NOT NULL` — milli-units of stock after this movement.
- `source_type / source_id / source_line_id` — which order line / product triggered this movement.
- `deduction_key TEXT` — unique key for idempotency; `UNIQUE (deduction_key, inventory_item_id) WHERE movement_type = 'SALE_DEDUCTION' AND deduction_key IS NOT NULL` ensures exactly-one deduction per `(source_line_id, inventory_item_id)`.
- `reverses_movement_id INTEGER REFERENCES inventory_movements(id) ON DELETE RESTRICT` — which deduction this restoration reverses; `UNIQUE (reverses_movement_id) WHERE movement_type = 'STOCK_RESTORATION' AND reverses_movement_id IS NOT NULL` ensures at most one reversal per deduction.
- `user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`
- `reason TEXT NOT NULL DEFAULT ''`
- `created_at TEXT NOT NULL DEFAULT (datetime('now'))`
- Two append-only triggers: `trg_inventory_movements_no_update` and `trg_inventory_movements_no_delete` prevent any UPDATE or DELETE on the ledger.

### Unique indexes
- `idx_inventory_movements_deduction_key` — one deduction per `(deduction_key, inventory_item_id)`.
- `idx_inventory_movements_reversal` — one reversal per deduction.

## 3. Design decisions

### Scaled integer (milli-units)
- All stock quantities are stored as signed milli-unths (`/1000` of the legacy REAL value).
- This prevents floating-point drift on repeated deductions/restorations.
- Conversion functions: `milliToNumber`, `milliToText`, `numberToMilli`, `textToMilli`.

### Exactly-once deduction
- A `deduction_key` (generated per order-line × ingredient) is stored in the `inventory_movements` row.
- The unique index `idx_inventory_movements_deduction_key` prevents a second deduction for the same `(source_line_id, inventory_item_id)` pair.
- If `sendOrderToKitchen` is called twice on the same order, the second call is a no-op (no duplicate deduction).

### One reversal per deduction
- The unique index `idx_inventory_movements_reversal` ensures a given deduction can be reversed at most once.
- Reversal can happen via `cancelOrderLine` (before preparation) or `manualRestoreStock` (requires `inventory.manage` + `inventory.override`).
- After a reversal, further attempts throw `VALIDATION_ERROR: 'This deduction has already been restored.'`

### Cancellation rules
- **Before preparation** (`kitchen_status = 'sent'`): cancelling a line automatically restores its deduction via `restoreDeductedLines`, respecting the `has_reversal` guard.
- **After preparation** (`kitchen_status = 'preparing'`, `'ready'`, `'completed'`): cancellation does **not** restore inventory (the food has already been prepared/served).
- Refund (via `refund-service`) also does **not** restore inventory.

### Insufficient stock override
- `sendOrderToKitchen` / `deductKitchenLines` compute required vs. available milli-units per ingredient.
- If any ingredient is short and `allowShortage` is not set, the entire send is rejected with `INSUFFICIENT_STOCK` and nothing is deducted (atomic rollback).
- If `allowShortage: true` and `inventory.override` permission is present, the send proceeds, a `MANUAL_ADJUSTMENT` (or `PURCHASE_RECEIVED`-style) movement is recorded with the given reason, and stock can go negative.
- Override requires `inventory.manage` + `inventory.override` and a non-empty reason; the reason is audited.

### Manual restoration
- Requires both `inventory.manage` and `inventory.override` permissions.
- Can restore a previously deducted sale deduction that has not yet been reversed.
- Is refused (throws `VALIDATION_ERROR`) if no original deduction exists, or if the deduction has already been restored (`has_reversal = 1`).
- The restoration is recorded with `STOCK_RESTORATION` movement type and a user-supplied reason.

### Unit conversions
- An inventory item's base unit is its `unit` column (e.g. `'kg'`).
- Optional `inventory_unit_conversions` rows allow expressing the same stock in other units with rational conversion factors (`factor_num / factor_den`).
- Example: 1 kg = 1000 g → `factor_num = 1, factor_den = 1000` for the `'g'` conversion.
- Conversions are used when recipe quantities specify a unit different from the item's base unit; the system converts milli-units accordingly.

### Refund does not restore inventory
- Per design, refunding a completed order only marks the payment as refunded; it does not touch `inventory_movements` or `stock_qty_milli`.
- This is intentional: once food is prepared and served, the inventory deduction stands even if the customer later refunds.

## 4. API surface

### Electron services
- `deductKitchenLines(token, orderId, overrideValue?)` — aggregate lines, check stock, apply deductions, record ledger movements, return `{ movements, overdrawn }`.
- `applyStockMovement(input)` — low-level atomic movement: `{ itemId, movementType, deltaMilli, sourceType, sourceId, sourceLineId, userId, reason }`.
- `restoreDeductedLines(orderId, lineStatuses, actor, reason)` — restores sent-line deductions; `lineStatuses` maps line IDs to their current `kitchen_status`; guard checks `sent` status.
- `adjustInventoryStock(idInput, input, actor)` — explicit stock adjustment with `movementType` from `{'MANUAL_ADJUSTMENT', 'PURCHASE_RECEIVED', 'WASTE', 'SPOILAGE'}`, `reason`, and `quantity` (milli-units).
- `manualRestoreStock(input, actor)` — requires `inventory.manage` + `inventory.override`; restores one deduction per `(orderId, lineId)`.
- `setUnitConversion(input, actor)` / `removeUnitConversion(itemId, unit, actor)` / `listUnitConversions(itemId, actor)` — CRUD on `inventory_unit_conversions`.
- `listInventoryMovements(actor, itemId?)` — list all ledger movements, filterable by `itemId`.

### Renderer (via `getElectronApi().inventory`)
- `adjust(token, id, { movementType, reason, quantity })` — adjust stock and record `MANUAL_ADJUSTMENT` movement.
- `movements(token, itemId?)` — list movements for an item.
- `restore(token, { movementId, reason })` — manual restoration (requires both permissions).
- `conversions(token, itemId)` — list unit conversions for an item.
- `setConversion(token, { inventoryItemId, unit, factorNum, factorDen })` — add a conversion.
- `removeConversion(token, itemId, unit)` — remove a conversion.

### IPC handlers (main → preload → renderer)
- `inventory:adjust`, `inventory:movements`, `inventory:restore`, `inventory:conversions`, `inventory:conversion:set`, `inventory:conversion:remove`.

## 5. Cloud sync
- The new `inventory_movements` table, `inventory_unit_conversions`, `stock_qty_milli`, `quantity_milli`, and `product_id` on `order_lines` are **local-only**.
- Existing `TABLE_SPECS` in `sync-service.ts` are unchanged; new columns are not pushed to the head office.
- Cloud sync continues to operate on the legacy REAL columns only.

## 6. Migration and upgrade path

### Fresh install
- Migration `039_inventory_deduction.sql` is applied in filename order alongside existing migrations.
- Seed `039_inventory_override_seed.sql` adds the `inventory.override` permission and grants it to owner, system_admin, branch_manager.

### Existing installation (no 039 yet)
- Add migration `039_inventory_deduction.sql` as a new file.
- Add seed `039_inventory_override_seed.sql` as a new file.
- The migration adds columns with `DEFAULT 0` and creates triggers/indexes conditionally (`IF NOT EXISTS`), so re-running on an already-migrated database is a no-op.
- After migration, run the application once to backfill `stock_qty_milli` and `quantity_milli` from the legacy REAL columns (the migration includes `UPDATE ... SET stock_qty_milli = CAST(ROUND(stock_qty * 1000) AS INTEGER)` statements).
- Permissions are seeded via `INSERT OR IGNORE` so they won't duplicate.

## 7. Testing

### Disposable-DB suite (`scripts/test/inventory-deduction-test.cjs`)
1. **Create stock items and products with recipes** — verify items and products are created with milli columns backfilled.
2. **Multi-line/multi-ingredient deduction aggregates and records movements** — one deduction per ingredient; 3 movements for 2 products with 3 total ingredient lines; all movement types are `SALE_DEDUCTION`.
3. **Duplicate send does not deduct again** — calling `sendOrderToKitchen` twice on the same order is a no-op.
4. **Insufficient stock blocks the whole send and rolls back** — `INSUFFICIENT_STOCK` thrown; stock quantities unchanged; order lines remain `new`.
5. **Authorized shortage override creates a negative balance and audits it** — `allowShortage: true` + `inventory.override` permission → negative `stockQty`; `audit_logs` entry with action `inventory.stock_override`.
6. **Cancelling a sent line before preparation restores its deduction** — line `kitchen_status` becomes `'cancelled'`; stock quantity restored; movement `STOCK_RESTORATION` recorded.
7. **Cancelling a prepared line does not restore its deduction** — line already beyond `sent`; stock unchanged.
8. **Manual restore works for an unreversed deduction and is refused twice** — authorized restore restores stock; second attempt throws `VALIDATION_ERROR`.
9. **Rollback leaves stock and line statuses untouched when one ingredient is short** — if any ingredient in a multi-ingredient order is insufficient, the entire transaction rolls back: no deductions, no status changes, stock unchanged.
10. **Two orders cannot oversell the same ingredient** — sending to kitchen on order A deducted 2 kg; order B with the same ingredient is blocked by `INSUFFICIENT_STOCK`; order A's stock remains 1 kg.
11. **Unit conversion g to kg is applied** — recipe specifies `quantity: 500, unit: 'g'`; conversion `1 g = 1/1000 kg`; deduction uses converted milli-units; stock decreases accordingly.
12. **Refunding a completed order does not restore deducted stock** — after `sendOrderToKitchen` + `advanceOrderStatus` to `'completed'` + `refund`, stock and ledger are unchanged.

All 12 checks pass.

### Existing test suites still pass
- `npm run test:platform` — 5/5
- `npm run test:pos` — 12/12
- `npm run test:production` — 12/12
- `npm run test:foundation` — 18/18
- `npm run test:products` — 15/15
- `npm run test:tables` — 20/20
- `npm run test:tables:lines` — 5/5
- `npm run test:inventory` — 8/8
- `npm run test:inventory:deduction` — 12/12
- `npx tsc -b --pretty false` — passes
- `npx tsc -p tsconfig.electron.json --noEmit --pretty false` — passes
- `npm run electron:compile` — passes
- `npm run lint -- --deny-warnings` — 0 warnings

## 8. Limitations and edge cases

- **Restored-and-reopened lines are not automatically re-deducted:** If a line's deduction was restored (cancellation before preparation) and the line is later sent again (e.g., order reopened), a new deduction occurs. This is expected behavior; the system does not re-apply the original deduction automatically.
- **Refund does not restore inventory:** Once food is prepared and served, the deduction stands even if the customer later refunds.
- **Override requires both `inventory.manage` + `inventory.override`:** A user with only `inventory.manage` cannot override insufficient stock; a user with only `inventory.override` cannot manually adjust stock.
- **Manual restoration guard:** Cannot restore a deduction that has already been reversed; cannot restore twice.
- **Conversion CRUD is permission-gated:** `inventory.manage` required to set/remove conversions.
- **Ledger is append-only:** No UPDATE or DELETE on `inventory_movements`; the database schema enforces this via triggers.
- **Cloud sync unchanged:** New columns and ledger are local-only unless explicitly added to `TABLE_SPECS`.
- **Product UID → numeric product ID resolution:** `order_lines.product_id` is nullable; custom/legacy lines without a product link do not trigger deduction. This is intentional for backward compatibility.