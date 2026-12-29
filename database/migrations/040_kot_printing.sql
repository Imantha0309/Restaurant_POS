-- Kitchen Order Ticket (KOT) printing.
--
-- Tracks every physical KOT produced for an order so a kitchen ticket is
-- printed exactly once per send batch, reprints are explicitly marked REPRINT,
-- and cancellation tickets are recorded separately. Kot numbers are generated
-- from the `kot` counter (atomic, clock-free) and never reused.
--
-- `line_ids` is a JSON array of order_line ids included in this ticket. A
-- 'new' ticket covers only the lines sent in that batch (additional items sent
-- later get their own ticket); previous items are never reprinted unless the
-- user explicitly requests a reprint.
--
-- Local only: cloud sync column lists are unchanged.

CREATE TABLE IF NOT EXISTS kot_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kot_no TEXT NOT NULL UNIQUE,
  order_id INTEGER NOT NULL REFERENCES table_orders(id) ON DELETE CASCADE,
  line_ids TEXT NOT NULL DEFAULT '[]',
  kot_type TEXT NOT NULL CHECK (kot_type IN ('new', 'reprint', 'cancellation')),
  is_reprint INTEGER NOT NULL DEFAULT 0,
  printed_at TEXT NOT NULL DEFAULT (datetime('now')),
  printed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  paper_width TEXT NOT NULL DEFAULT '58',
  content_hash TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_kot_tickets_order_id ON kot_tickets(order_id);
CREATE INDEX IF NOT EXISTS idx_kot_tickets_kot_no ON kot_tickets(kot_no);
CREATE INDEX IF NOT EXISTS idx_kot_tickets_branch_time ON kot_tickets(branch_id, id DESC);
