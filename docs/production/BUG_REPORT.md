# Production Bug Report

Severity: **P0** financial loss / security breach / corruption; **P1** important functionality broken; **P2/P3** workflow or polish. All reproduction steps below use disposable databases created by the service tests or `npm run test:production`; no real restaurant data was touched. Line numbers refer to the current working tree.

## Fixed — P0

### BUG-001 — Table-order refunds allowed 100× the paid amount

- **Severity:** P0 (cash loss)
- **File:** `electron/services/refund-service.ts:62`, `electron/services/refund-service.ts:131`
- **Root cause:** `tableOrderTotalCents()` sums `order_lines.unit_price_cents * quantity` plus `table_orders.*_cents`, i.e. integer cents. `createRefund()` then did `paidCents = Math.round(tableOrderTotalCents(orderId!) * 100)`, treating cents as rupees. A Rs. 100 paid order appeared to allow Rs. 10,000 in refunds.
- **Reproduction (before fix):** settle a table order with one line `unit_price_cents=10000, quantity=1` (Rs. 100), call `refunds.createRefund(token, { orderId, amount: 500, reason: 'Over refund' })`. Before fix it succeeded and inserted 50,000 cents; expected `VALIDATION_ERROR`.
- **Fix:** `paidCents = tableOrderTotalCents(orderId!)`; added `Number.isSafeInteger(amountCents)` validation.
- **Regression:** `scripts/test/production-regression-test.cjs` case 1 (`npm run test:production` 4/4).
- **Status:** Fixed.

### BUG-002 — POS sales accepted negative line prices and unsafe cent amounts

- **Severity:** P0 (manipulated totals / potential integer overflow)
- **File:** `electron/services/pos-sales-service.ts:62`, `:122`, `:204`, `:225`, `:236`
- **Root cause:** `unitPrice` only checked `Number.isFinite`; negative line prices could offset positive lines (e.g. +100 and -50 yielding total 50) while still passing screen-total verification. No safe-integer guard on cents.
- **Reproduction (before fix):** `pos.createPosSale({ ..., total: 50, tenderedAmount: 100, lines: [{ unitPrice: 100, quantity: 1 }, { unitPrice: -50, quantity: 1 }] }, actor)` stored a paid sale.
- **Fix:** reject `unitPrice < 0`, require safe integer quantity/cents, and assert safe cents for line totals, total and tendered amount. Valid pricing rules unchanged.
- **Regression:** `scripts/test/production-regression-test.cjs` case 2.
- **Status:** Fixed.

## Fixed — P1

### BUG-003 — Refund records and audits stamped with the wrong branch

- **Severity:** P1 (branch data integrity / reporting)
- **File:** `electron/services/refund-service.ts:102`, `:114`, `:134`, `:173`, `:193`
- **Root cause:** refunds were stamped with `resolveWriteBranchId(actor)`. A global owner refunding a branch-2 sale recorded it under their default branch (BR1), hiding it from that branch's refund list/audit.
- **Reproduction (before fix):** as owner, refund a paid order whose `branch_id=2`; `refunds.branch_id` was 1.
- **Fix:** stamp `sale.branch_id` / `order.branch_id` on both `refunds` and `recordAudit`.
- **Regression:** `scripts/test/production-regression-test.cjs` case 1 asserts `refunds.branch_id === branchB`.
- **Status:** Fixed.

### BUG-004 — Non-cash POS payment accepted below total as `paid`

- **Severity:** P1 (short payment recorded as paid)
- **File:** `electron/services/pos-sales-service.ts:228`
- **Root cause:** the tendered check only ran for `paymentMethod === 'cash'`; a card/LankaQR sale with `tenderedAmount < total` could be saved with `payment_status='paid'`.
- **Fix:** reject `tenderedAmount < total` for all payment methods; cash retains the existing message, other methods get `'Tendered amount is less than total payable.'`.
- **Regression:** existing `test:pos` 12/12 (case 3 cash under-tender) plus reviewed non-cash path.
- **Status:** Fixed.

### BUG-005 — Branch manager could set PINs / unlock users in another branch

- **Severity:** P1 (unauthorized cross-branch user management)
- **File:** `electron/services/auth-service.ts:635` (`setPin`), `:877` (`unlockUser`)
- **Root cause:** `setPin` checked target roles but not target branch; `auth:unlockUser` (PIN-based manager recovery, no session token) checked manager role/PIN but not target branch.
- **Reproduction (before fix):** manager in BR1 with valid PIN calls `auth.setPin(br2CashierId, '1357', managerIdentity)` or `auth.unlockUser(br2CashierId, managerId, managerPin)` — both succeeded.
- **Fix:** compare target `branch_id` with `getBranchIdsForUser(actor.userId)` for non-global managers/owners; throw `FORBIDDEN`.
- **Regression:** `scripts/test/production-regression-test.cjs` case 3; `test:access` 18/18 still passes.
- **Status:** Fixed.

### BUG-006 — Delivery and KDS IPC handlers allowed cross-branch access

- **Severity:** P1 (unauthorized cross-branch read/modify via direct IPC)
- **File:** `electron/ipc/index.ts:283-295`
- **Root cause:** `delivery:receiveOrder`, `acceptOrder`, `rejectOrder`, `getIncomingOrders`, `getOrdersByPlatform`, `kds:sendOrder` and `delivery:updateStatus` queried `table_orders` by id/platform without `assertBranchAccess` or `branchFilterClause`; a branch-scoped user with the relevant permission could read or change another branch's delivery order by calling IPC directly.
- **Fix:** capture the actor from `requirePermission`, select `branch_id`, call `assertBranchAccess(actor, order.branch_id)`, filter list queries with `branchFilterClause('o.branch_id', actor)`, and stamp newly received delivery orders with `resolveWriteBranchId(actor)`.
- **Regression:** compiled and type-checked; full service suites pass. Direct handler-level IPC smoke remains blocked by headless `test:ipc` limitation (see `TEST_RESULTS.md`).
- **Status:** Fixed (code-level verification).

### BUG-007 — Signed-in reports displayed hard-coded demo sales and top items

- **Severity:** P1 (false financial figures in production UI)
- **File:** `src/features/reports/ReportsPage.tsx:84`, `:98`, `:183`, `:209`
- **Root cause:** `DEMO_SALES` and `DEMO_TOP_ITEMS` were rendered unconditionally, even when `source === 'live'`; empty live summaries fell back to demo revenue and status counts.
- **Reproduction (before fix):** sign in as owner/manager with no matching orders; Reports showed non-zero demo revenue, channel breakdown, status bars and top items.
- **Fix:** demo figures only when `source === 'demo'` (signed-out preview); signed-in empty state shows zeros and explicit "No sales recorded yet." / "No item ranking available yet." / "Live data pending".
- **Regression:** `npx tsc -b` and `npm run lint -- --deny-warnings` pass; no UI automation in this pass.
- **Status:** Fixed (logic-level).

## Documented — missing features (awaiting business decision, NOT implemented)

### MISS-001 — Automatic inventory deduction is not implemented

- **Severity:** P1 (business impact: stock counts never decrease on sale; recipes unused)
- **Files:** `electron/services/inventory-service.ts` (manual CRUD only), `electron/services/products-service.ts` (`product_recipes` CRUD), `electron/services/pos-sales-service.ts` and `electron/services/table-orders-service.ts` (no stock writes).
- **Current behavior:** selling a product does not deduct `inventory_items.stock_qty` nor consume `product_recipes` lines; stock only changes when a user edits the item manually.
- **Business impact:** stock reports and low-stock alerts are unreliable for a real restaurant; recipe-based ingredient usage is ignored.
- **Recommendation:** introduce a transactional deduction step in the sale/settle paths (using `product_recipes` when present, with rollback and audit of each delta), plus a corresponding restoration on refund; define whether deduction occurs at order send, serving or payment. **Implementation requires your decision on timing and rounding rules.**

### MISS-002 — KOT printing is not implemented

- **Severity:** P1 (business impact: no paper ticket to kitchen)
- **Files:** `electron/services/kitchen-service.ts`, `electron/ipc/index.ts` (`kitchen:board`, `kitchen:advance`, `tableOrders:sendToKitchen`), `src/features/kitchen/KitchenPage.tsx`, `electron/platform/receipt-print.ts` (receipt printing only).
- **Current behavior:** "Kitchen KOT" is a KDS/kitchen display feature (`kitchen_kot`). Sending an order marks `order_lines.kitchen_status='sent'` and shows it on the kitchen screen; there is no `printer:printKot` IPC, KOT template or duplicate-KOT suppression flag. Receipt printing works for POS bills (`PrintReceiptDialog.tsx`) and table bills (`printOrderBill` sets `bill_printed_at`).
- **Business impact:** restaurants requiring paper KOTs in the kitchen cannot produce them from the app.
- **Recommendation:** specify KOT printer station mapping, template, reprint/duplicate rules, and fallback behavior before implementing. **Do not assume a workflow.**

## Remaining risks (documented, not changed)

| ID | Severity | Finding | File(s) | Recommendation |
| --- | --- | --- | --- | --- |
| RISK-001 | P2 | **FIXED** — POS sale idempotency implemented: renderer-generated `idempotencyKey`, fingerprint, partial unique index, atomic replay/conflict in `pos-sales-service.ts`, 8 new regression cases. See `docs/production/POS_SALE_IDEMPOTENCY.md`. | `database/migrations/038_pos_sale_idempotency.sql`, `electron/services/pos-sales-service.ts`, `src/features/pos/POSPage.tsx`, `scripts/test/production-regression-test.cjs` | No action needed; renderer restart without a retained cart/key remains a documented limitation. |
| RISK-002 | P2 | Reports load `snapshot.orders` (limited to `RECENT_ORDERS = 6` in `tables-shared.ts`) and never include `pos_sales`. | `ReportsPage.tsx`, `tables-shared.ts` | Add a persisted reports query service over `pos_sales` + `table_orders` with date/branch filters. |
| RISK-003 | P2 | Delivery IPC handlers still query/write `sqliteAdapter` directly outside a service and without a single transaction on multi-step receive. | `electron/ipc/index.ts:283-295` | Extract to a delivery service with actor checks, transaction and audit (Step 2+ cleanup). |
| MISS-003 | P2 | No cash drawer / shift closing / cash-in-out ledger. | `pos-sales-service.ts`, `database/migrations/` | Define cash-management requirements before implementing. |
| RISK-004 | P3 | `printer:printReceipt` has no session/permission check; it only prints the invoking window's DOM. | `electron/ipc/index.ts:276` | Add a permission check if non-renderer callers or untrusted content become possible. |
| RISK-005 | P2 | Cloud sync pull applies categories/products/settings/policies/features/users only — no financial tables are overwritten. Verified safe; do not extend without review. | `sync-service.ts:1313-1344` | Keep financial tables out of cloud pull. |

## Test-added note

`scripts/test/production-regression-test.cjs` (npm script `test:production`) contains four small targeted regression cases: table-order refund cap + branch stamping, negative POS line price, cross-branch manager PIN/unlock denial, and transaction rollback of receipt counters. Full results in `TEST_RESULTS.md`.
