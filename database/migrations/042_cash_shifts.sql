-- Cashier shift management and cash drawer ledger.
--
-- Additive migration: creates `cash_shifts` and `cash_movements` tables and a
-- nullable `shift_id` foreign key on `pos_sales` so cash sales can be
-- associated with the shift that took them. Existing installations and
-- existing sales are unaffected.
--
-- `cash_shifts.shift_no` is minted from the `shift` counter (atomic,
-- clock-free) inside the same transaction that opens the shift, so two tills
-- can never mint the same shift number and a failed open consumes nothing.
-- The partial unique index guarantees at the schema level that a cashier has
-- at most one open shift per branch, even if two processes race to open one.
--
-- `cash_movements` is an append-only ledger: BEFORE UPDATE/DELETE triggers
-- reject any modification, mirroring `inventory_movements`. Every movement
-- carries a signed `amount_cents` (positive = into drawer, negative = out of
-- drawer) and the running `balance_after_cents`.

CREATE TABLE IF NOT EXISTS cash_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_no TEXT NOT NULL UNIQUE,
  cashier_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cashier_name TEXT NOT NULL DEFAULT '',
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')) DEFAULT 'open',
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  opening_cash_cents INTEGER NOT NULL DEFAULT 0 CHECK (opening_cash_cents >= 0),
  expected_cash_cents INTEGER NOT NULL DEFAULT 0,
  actual_cash_cents INTEGER,
  discrepancy_cents INTEGER,
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  close_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_cash_shifts_branch_status ON cash_shifts(branch_id, status);
CREATE INDEX IF NOT EXISTS idx_cash_shifts_cashier ON cash_shifts(cashier_user_id, status);
CREATE INDEX IF NOT EXISTS idx_cash_shifts_opened_at ON cash_shifts(opened_at);

-- At most one open shift per cashier per branch. Enforced in the schema so a
-- concurrent open cannot slip through a transactional pre-check.
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_shifts_one_open_per_cashier_branch
  ON cash_shifts(cashier_user_id, branch_id)
  WHERE status = 'open';

CREATE TABLE IF NOT EXISTS cash_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id INTEGER NOT NULL REFERENCES cash_shifts(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'cash_in',
    'cash_out',
    'float_top_up',
    'refund_payout',
    'sale_deposit',
    'adjustment'
  )),
  amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
  balance_after_cents INTEGER NOT NULL,
  source_type TEXT,
  source_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_shift ON cash_movements(shift_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_source ON cash_movements(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_cash_movements_created_at ON cash_movements(created_at);

-- Append-only ledger: movements can never be updated or deleted once written.
CREATE TRIGGER IF NOT EXISTS trg_cash_movements_no_update
BEFORE UPDATE ON cash_movements
BEGIN
  SELECT RAISE(ABORT, 'Cash movements are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_cash_movements_no_delete
BEFORE DELETE ON cash_movements
BEGIN
  SELECT RAISE(ABORT, 'Cash movements cannot be deleted');
END;

-- Link POS sales to the shift that took them. Local-only concept: cloud sync
-- column lists are unchanged and this column is not pushed to head office.
ALTER TABLE pos_sales ADD COLUMN shift_id INTEGER REFERENCES cash_shifts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_pos_sales_shift ON pos_sales(shift_id);
