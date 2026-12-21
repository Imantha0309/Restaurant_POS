# Phase 1: Foundation

Goal: make the local data safe to sync and the sales correct. There is no cloud yet. This is much easier now, before real sales exist.

Always test migrations on a **copy** of a database, never the only one.

## 1.1 Don't lose sales in a power cut

**Why:** the database currently saves in a fast mode. If the power fails, the last few sales can vanish.

**Files:** `electron/database/index.ts`, `scripts/test/foundation-test.cjs`

**Steps**
1. In `scripts/test/foundation-test.cjs`, add a test that reads `dbModule.getDatabase().pragma('synchronous', { simple: true })` and expects `2`.
2. Run `npm run test:foundation`. The new test should fail (it reads `1`).
3. In `openDatabase`, next to the other `pragma` lines, add `connection.pragma('synchronous = FULL')`.
4. Run the test again.

**Done when:** the test reads `2` and passes.

## 1.2 Keep demo data out of real installs

**Why:** a new install gets fake customers, tables and orders. Later these would reach head office as real sales.

**Files:** `database/seeds/`, `electron/database/index.ts` (`runSeeds`), `electron/main/index.ts` (`initializeDatabase`), the test scripts

**Steps**
1. Open each file in `database/seeds/`. Mark every `INSERT` as **needed** (permissions, roles, features, settings) or **demo** (customers, tables, reservations, orders, activity, sample products).
2. Zones are in the same file as demo data. Keep one default zone as needed; treat the rest as demo. Ask if unsure.
3. Create `database/seeds-demo/` and move the demo statements there. Keep file names starting with numbers, so they run in order.
4. Change `runSeeds` so it can also run the demo folder when asked. Existing databases must not run anything twice (they are recorded by file name in `seed_history`).
5. In `initializeDatabase`, ask for demo data only when `app.isPackaged` is false.
6. Make the tests ask for demo data, because they rely on it.
7. Add a test: a database without demo data has no customers and no orders, but still has permissions and roles.

**Check your work:** delete nothing from your real database. The test uses a temporary one.

**Done when:** the new test passes and `npm run test:tables` still passes.

## 1.3 Give every synced record a global ID

**Why:** every branch numbers its rows 1, 2, 3. In the cloud, "order 5" from two branches would clash. A random `uid` never clashes.

**Ask a senior to review.**

**Files:** a new file `database/migrations/007_add_uid.sql`

**Tables:** `pos_sales`, `pos_sale_lines`, `table_orders`, `order_lines`, `bill_splits`, `bill_split_lines`, `table_merges`, `table_merge_members`, `reservations`, `customers`, `table_activity`, `audit_logs`, `zones`, `dining_tables`, `waiter_sections`, `users`, `product_categories`, `products`.

**Steps**
1. Do **not** change the existing `id` columns. The app keeps using them.
2. For each table, write these four statements (example for `customers`):

```sql
ALTER TABLE customers ADD COLUMN uid TEXT;
UPDATE customers SET uid = lower(hex(randomblob(16)));
CREATE UNIQUE INDEX idx_customers_uid ON customers(uid);
CREATE TRIGGER trg_customers_uid AFTER INSERT ON customers WHEN NEW.uid IS NULL
BEGIN
  UPDATE customers SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
END;
```

3. Add a test: for every table in the list, no row has an empty or repeated `uid`.
4. Add a test: insert a new customer and read back its `uid`.
5. Try the migration on a copy of a database that already has data.

**Done when:** both tests pass and all older tests still pass.

## 1.4 Store money as whole cents

**Why:** computers store decimals approximately, so totals can drift by a cent. Whole numbers don't. Rs. 12.50 is stored as `1250`.

**Ask a senior to review.** This touches many files.

**Columns to change**

| Table | Columns |
|---|---|
| `pos_sales` | `subtotal`, `service_charge`, `tax_amount`, `discount_amount`, `total`, `tendered_amount`, `change_amount` |
| `pos_sale_lines` | `unit_price`, `line_total` |
| `order_lines` | `unit_price` |
| `table_orders` | `discount_amount`, `service_charge`, `tax_amount` |
| `bill_splits`, `bill_split_lines` | `amount` |
| `dining_tables` | `min_charge` |

`products.price` and `cost_price` are already whole numbers. Treat them as cents.

**Steps**
1. Write a migration. For each column: `UPDATE t SET x = ROUND(x * 100);` then `ALTER TABLE t RENAME COLUMN x TO x_cents;`.
2. Add two tiny helpers in the main process: `toCents(rupees)` = `Math.round(rupees * 100)` and `toRupees(cents)` = `cents / 100`.
3. Run the tests. Every query still using an old column name will fail. Fix them one by one: `toCents` when saving, `toRupees` when reading.
4. The screens must keep receiving rupees. Don't change anything in `src/`.
5. Update the seed files so new databases store cents.
6. Add a test: sell 3 items at Rs. 0.10 and check the stored total is exactly `30`.

**Done when:** the new test and all older tests pass, and prices on screen look the same as before.

## 1.5 Receipt numbers that can't collide

**Why:** receipt numbers use the clock plus a random number, so two sales can get the same one and the second fails.

**Files:** `electron/services/pos-sales-service.ts` (`makeReceiptNo`), `electron/services/table-orders-service.ts` (`nextOrderNo`), `electron/services/settings-service.ts`, a new migration

**Steps**
1. Migration: a table `counters(name TEXT PRIMARY KEY, value INTEGER NOT NULL)`.
2. Add a setting `branch.code` (short text, default `BR1`) in `DEFAULT_SETTINGS` and its validation.
3. Write a function that adds 1 to a counter and returns it: `INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`.
4. Call it **inside** the same transaction that saves the sale. If the sale fails, the number is not used up.
5. Build the number as `BR1-TERM-01-000001`.
6. Do the same for table order numbers.
7. Add tests: 10,000 sales have 10,000 different numbers; a failed sale doesn't skip a number.

Restoring an old backup can repeat numbers. That is acceptable.

**Done when:** both tests pass.

## 1.6 The backend decides the totals

**Why:** the app saves whatever total the screen sends. A bug could record the wrong amount of money.

**Ask a senior to review.**

**Files:** `electron/services/pos-sales-service.ts` (`createPosSale`), `src/features/pos/hooks/usePosOrder.ts` (read only, for the formula), `electron/services/table-orders-service.ts`

**Steps**
1. Read `usePosOrder.ts` and write down the order of the sums: subtotal, service charge, tax, loyalty discount, cash rounding (`applyCashRounding`).
2. In the main process, write a function that does the same sums from the lines and `getSettings()`. Don't import from `src/`; copy the formula.
3. The loyalty rate is `0` in `POSPage.tsx`. Use `0` in the backend and don't accept a discount from the screen.
4. In `createPosSale`, compare your total with the screen's. If different, throw `new AppError('VALIDATION_ERROR', 'The total has changed. Please review the bill.')`.
5. Save the audit entry (`recordAudit`) inside the same transaction as the sale.
6. Add tests: a wrong total is rejected; correct totals pass with tax on, tax off, and each rounding option.
7. Check how table order bills and bill splits are totalled, and apply the same rule.
8. Ask the owner: the till shows tax 8% and service 10% when signed out, but a new database has both off. Which is right?

Prices are checked later, in task 3.1.

**Done when:** the tests pass and a normal sale in the app still works.

## 1.7 Make the tables screen stay fast

**Why:** with a lot of old orders the tables screen gets slow, because two queries read all history.

**Files:** `electron/services/tables-shared.ts` (`readSnapshot`), `electron/services/reservations-service.ts` (`getReservationRecord`), a new migration

**Steps**
1. New migration:

```sql
CREATE INDEX idx_table_orders_table_recent ON table_orders(table_id, created_at, id);
CREATE INDEX idx_table_orders_customer ON table_orders(customer_id, created_at, completed_at);
CREATE INDEX idx_table_orders_open ON table_orders(status) WHERE status NOT IN ('completed','cancelled');
```

2. In `readSnapshot`, replace the "recent orders" query (it uses `ROW_NUMBER`) with:

```sql
SELECT id FROM table_orders WHERE status NOT IN ('completed','cancelled')
UNION SELECT o.id FROM dining_tables t JOIN table_orders o ON o.id IN
  (SELECT id FROM table_orders WHERE table_id = t.id ORDER BY created_at DESC, id DESC LIMIT 6)
UNION SELECT o.id FROM customers c JOIN table_orders o ON o.id IN
  (SELECT id FROM table_orders WHERE customer_id = c.id ORDER BY created_at DESC, id DESC LIMIT 6)
```

3. Rewrite the activity history query the same way: latest 30 per table. Add an index on `table_activity(table_id, created_at, id)` if there isn't one.
4. Put `EXPLAIN QUERY PLAN` in front of each query in a SQLite tool. You should not see `SCAN table_orders` or `SCAN table_activity`.
5. `getReservationRecord` loads everything to find one reservation. Replace it with a query for that one row.
6. Remove indexes that repeat a `UNIQUE` column or the start of another index.

**Done when:** the plans show no full scan and `npm run test:tables` passes. (With 30,000 old orders the load should drop from about 116 ms to about 15 ms.)

## 1.8 Show times in Sri Lanka time

**Why:** the database stores UTC time with no marker. The screen reads it as local time, so clocks are 5½ hours out.

**Files:** `src/features/tables/utils.ts` (`formatTime`, `formatDateTime`, `formatElapsed`), `src/features/customers/CustomersPage.tsx` (`formatDate`)

**Steps**
1. Add one function, `parseDbTime(value)`: if the value looks like `2026-01-31 10:20:30` (a space, no `Z`), turn it into `2026-01-31T10:20:30Z`; otherwise leave it.
2. Use it in all four formatting functions. `formatElapsed` already does this; make it use the shared one.
3. Reservation times are also saved as UTC (see `normalizeDateTime`), so they need it too.
4. Test by hand: make a reservation for 7:00 PM and check every screen shows 7:00 PM.

**Done when:** new orders, reservations and customer history show the correct local time.

## 1.9 Fix the tables UI test

**Why:** the test fails but reports success, so nobody notices.

**Files:** `scripts/test/tables-ui-qa.cjs`

**Steps**
1. Run `npm run test:tables:ui` and read the output. It says it timed out waiting for floor tables.
2. Find that wait in the script and compare its selector with what the screen renders now.
3. Fix the cause.
4. Make the script call `app.exit(1)` when any step fails.
5. The test rewrites files in `artifacts/`. Run `git checkout artifacts/` before committing.

**Done when:** it passes, and fails with an error if you break a step on purpose.

## 1.10 Add automatic checks on GitHub

**Why:** `main` was once broken without anyone noticing.

**Files:** new `.github/workflows/ci.yml`

**Steps**
1. Run on every pull request and push to `main`.
2. Install with `npm ci`, then run: `npm run lint -- --deny-warnings`, `npm run build`, `npm run test:foundation`, `npm run test:tables`, `npm run test:ipc`.
3. Electron needs a virtual screen on Linux: run `test:ipc` with `xvfb-run`.
4. Push a branch with a deliberate error and check the run turns red. Then remove the error.

**Done when:** `main` is green and a broken branch is red.

## 1.11 Review the unreviewed areas

**Why:** sign-in, permissions, backup and reservations haven't been checked closely.

**Do this with a senior.**

**Files:** `auth-service.ts`, `rbac-service.ts`, `backup-service.ts`, `reservations-service.ts` in `electron/services/`, and the handlers in `electron/ipc/`

**Steps**
1. For each handler, answer: Does it check permission? Does it check the type of every input? Can it be called without signing in?
2. Try bad inputs: empty, very long, negative numbers, wrong types.
3. Try restoring a damaged backup file (on a test database).
4. Write findings in a table: file and line, what happens, how serious. **Don't fix yet.**

**Done when:** the owner has read the findings and chosen which to fix.

## 1.12 Set the real app name

**Why:** the app calls itself "Electron". The name also decides the folder where the database is kept, so changing it later would "lose" the data.

**Files:** `package.json`, `electron/main/index.ts`

**Steps**
1. Ask the owner for the exact name.
2. Set `productName` in `package.json` and call `app.setName(...)` before anything reads `app.getPath('userData')`.
3. Run the app, check the window and menu, and print `app.getPath('userData')`.
4. Tell the team: existing test data stays in the old folder.

**Done when:** the window, menu and data folder show the real name.
