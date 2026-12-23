-- Refunds are their own records: the original sale is never edited.
-- A refund belongs to exactly one POS sale or one table order.

CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER REFERENCES pos_sales(id) ON DELETE SET NULL,
  order_id INTEGER REFERENCES table_orders(id) ON DELETE SET NULL,
  receipt_no TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_method TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((sale_id IS NOT NULL) <> (order_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_refunds_sale ON refunds(sale_id);
CREATE INDEX IF NOT EXISTS idx_refunds_order ON refunds(order_id);
CREATE INDEX IF NOT EXISTS idx_refunds_created ON refunds(created_at);
