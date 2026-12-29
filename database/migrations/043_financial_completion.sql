-- Financial completion & hardening.
--
-- Additive migration only: no existing column is renamed, dropped or
-- multiplied. Everything here is local-ledger infrastructure for split
-- payments, table-order payment capture, refund payout attribution and shift
-- reconciliation.
--
-- Local-only vs synced:
--   * `pos_sale_payments` and `table_order_payments` are local financial
--     ledgers. They carry `uid` (same convention as migration 010/037) so a
--     future sync pass can address them, but cloud sync column lists are not
--     changed here and neither table is pushed to head office yet.
--   * `table_orders.cashier_user_id` is local-only attribution for existing
--     and new orders.
--   * Refund payout attribution columns (`shift_id`, idempotency key/hash,
--     `supervisor_payout`) are local-only request-control/audit fields.
--   * Shift review columns are local-only manager workflow fields.
--
-- Rollback / recovery:
--   * The schema is additive; an older application build keeps working
--     against the same database (it ignores the new tables/columns, and the
--     triggers only guard rows the old build never touches after closure).
--   * A full rollback is a database restore from the pre-migration backup.
--     Manual downgrade requires dropping the new triggers and indexes, then
--     dropping the two payment tables and the added columns; because SQLite
--     cannot drop a column referenced by a trigger, drop triggers first.
--   * Never DELETE rows from the two payment tables to "reset" a shift: they
--     are immutable originals. Reverse with a refund record instead.

-- ---------------------------------------------------------------------------
-- 1. POS split payment rows
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS pos_sale_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES pos_sales(id) ON DELETE CASCADE,
  payment_method TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_reference TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  uid TEXT DEFAULT (lower(hex(randomblob(16))))
);

CREATE INDEX IF NOT EXISTS idx_pos_sale_payments_sale ON pos_sale_payments(sale_id, id);
CREATE INDEX IF NOT EXISTS idx_pos_sale_payments_method ON pos_sale_payments(payment_method, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_sale_payments_uid ON pos_sale_payments(uid);

-- Payment rows are the original financial record. A mistake is corrected with
-- a refund, never by editing or deleting the tender lines.
CREATE TRIGGER IF NOT EXISTS trg_pos_sale_payments_no_update
BEFORE UPDATE ON pos_sale_payments
BEGIN
  SELECT RAISE(ABORT, 'POS sale payments are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_pos_sale_payments_no_delete
BEFORE DELETE ON pos_sale_payments
BEGIN
  SELECT RAISE(ABORT, 'POS sale payments are immutable');
END;

-- Backfill one legacy single-payment row per existing sale with a positive
-- total. Guarded so re-running is impossible to duplicate and refunded/
-- zero-total rows are not invented.
INSERT INTO pos_sale_payments (sale_id, payment_method, amount_cents, payment_reference, created_at)
SELECT s.id,
       s.payment_method,
       s.total_cents,
       s.payment_reference,
       s.created_at
  FROM pos_sales s
 WHERE s.total_cents > 0
   AND NOT EXISTS (SELECT 1 FROM pos_sale_payments p WHERE p.sale_id = s.id);

-- ---------------------------------------------------------------------------
-- 2. Table-order payment capture
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS table_order_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES table_orders(id) ON DELETE CASCADE,
  payment_method TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_reference TEXT,
  shift_id INTEGER REFERENCES cash_shifts(id) ON DELETE SET NULL,
  cashier_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cashier_name TEXT,
  idempotency_key TEXT,
  idempotency_request_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  uid TEXT DEFAULT (lower(hex(randomblob(16))))
);

CREATE INDEX IF NOT EXISTS idx_table_order_payments_order ON table_order_payments(order_id, id);
CREATE INDEX IF NOT EXISTS idx_table_order_payments_shift ON table_order_payments(shift_id);
CREATE INDEX IF NOT EXISTS idx_table_order_payments_method ON table_order_payments(payment_method, created_at);
CREATE INDEX IF NOT EXISTS idx_table_order_payments_cashier ON table_order_payments(cashier_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_table_order_payments_uid ON table_order_payments(uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_table_order_payments_idempotency_key
  ON table_order_payments(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_table_order_payments_no_update
BEFORE UPDATE ON table_order_payments
BEGIN
  SELECT RAISE(ABORT, 'Table order payments are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_table_order_payments_no_delete
BEFORE DELETE ON table_order_payments
BEGIN
  SELECT RAISE(ABORT, 'Table order payments are immutable');
END;

-- Attribution column for existing and new table orders.
ALTER TABLE table_orders ADD COLUMN cashier_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_table_orders_cashier ON table_orders(cashier_user_id);

-- Backfill one legacy payment row for orders that were already marked paid or
-- refunded. Total = line subtotal + service charge + tax - discount. Orders
-- with no recorded method fall back to 'cash' so reporting has a bucket.
INSERT INTO table_order_payments
  (order_id, payment_method, amount_cents, payment_reference, cashier_user_id, cashier_name, created_at)
SELECT o.id,
       COALESCE(o.payment_method, 'cash'),
       COALESCE((SELECT SUM(l.unit_price_cents * l.quantity) FROM order_lines l WHERE l.order_id = o.id), 0)
         + COALESCE(o.service_charge_cents, 0)
         + COALESCE(o.tax_amount_cents, 0)
         - COALESCE(o.discount_amount_cents, 0),
       NULL,
       o.cashier_user_id,
       o.cashier_name,
       COALESCE(o.completed_at, o.created_at)
  FROM table_orders o
 WHERE o.payment_status IN ('paid', 'refunded')
   AND NOT EXISTS (SELECT 1 FROM table_order_payments p WHERE p.order_id = o.id)
   AND (
     COALESCE((SELECT SUM(l.unit_price_cents * l.quantity) FROM order_lines l WHERE l.order_id = o.id), 0)
     + COALESCE(o.service_charge_cents, 0)
     + COALESCE(o.tax_amount_cents, 0)
     - COALESCE(o.discount_amount_cents, 0)
   ) > 0;

-- ---------------------------------------------------------------------------
-- 3. Refund payout attribution, idempotency and supervisor disbursement
-- ---------------------------------------------------------------------------

ALTER TABLE refunds ADD COLUMN shift_id INTEGER REFERENCES cash_shifts(id) ON DELETE SET NULL;
ALTER TABLE refunds ADD COLUMN idempotency_key TEXT;
ALTER TABLE refunds ADD COLUMN idempotency_request_hash TEXT;
ALTER TABLE refunds ADD COLUMN supervisor_payout INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_refunds_shift ON refunds(shift_id);
CREATE INDEX IF NOT EXISTS idx_refunds_order_created ON refunds(order_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_refunds_idempotency_key
  ON refunds(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Shift review (discrepancy workflow for branch managers)
-- ---------------------------------------------------------------------------

ALTER TABLE cash_shifts ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (review_status IN ('pending', 'accepted', 'resolved'));
ALTER TABLE cash_shifts ADD COLUMN reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cash_shifts ADD COLUMN reviewed_at TEXT;
ALTER TABLE cash_shifts ADD COLUMN review_note TEXT;

CREATE INDEX IF NOT EXISTS idx_cash_shifts_review ON cash_shifts(branch_id, review_status, opened_at);

-- Closed shifts are immutable. Only the review workflow fields may change
-- after closure; every financial field and lifecycle column is frozen.
CREATE TRIGGER IF NOT EXISTS trg_cash_shifts_immutable_closed
BEFORE UPDATE ON cash_shifts
WHEN OLD.status = 'closed' AND (
  NEW.status IS NOT OLD.status OR
  NEW.shift_no IS NOT OLD.shift_no OR
  NEW.cashier_user_id IS NOT OLD.cashier_user_id OR
  NEW.cashier_name IS NOT OLD.cashier_name OR
  NEW.branch_id IS NOT OLD.branch_id OR
  NEW.opened_at IS NOT OLD.opened_at OR
  NEW.closed_at IS NOT OLD.closed_at OR
  NEW.opening_cash_cents IS NOT OLD.opening_cash_cents OR
  NEW.expected_cash_cents IS NOT OLD.expected_cash_cents OR
  NEW.actual_cash_cents IS NOT OLD.actual_cash_cents OR
  NEW.discrepancy_cents IS NOT OLD.discrepancy_cents OR
  NEW.closed_by IS NOT OLD.closed_by OR
  NEW.close_note IS NOT OLD.close_note
)
BEGIN
  SELECT RAISE(ABORT, 'Closed shifts are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_cash_shifts_no_delete_closed
BEFORE DELETE ON cash_shifts
WHEN OLD.status = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'Closed shifts cannot be deleted');
END;

-- ---------------------------------------------------------------------------
-- 5. Reconciliation integrity: one system cash movement per source
-- ---------------------------------------------------------------------------

-- A retried sale, table payment or refund must not create a second drawer
-- movement for the same source row. Manual movements (NULL/other source_type)
-- are not constrained by this guard.
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_movements_unique_system_source
  ON cash_movements(source_type, source_id)
  WHERE source_type IN ('pos_sale', 'table_order_payment', 'refund')
    AND source_id IS NOT NULL;
