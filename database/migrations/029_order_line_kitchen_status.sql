-- Kitchen status per order line (Step 2: Waiter, shared with the KDS work).
-- Lets the waiter see unsent vs sent items, re-send only new ones, and be
-- alerted when food is ready. Values are validated in the service:
-- new | sent | preparing | ready | served | cancelled.

ALTER TABLE order_lines ADD COLUMN kitchen_status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE order_lines ADD COLUMN sent_at TEXT;
ALTER TABLE order_lines ADD COLUMN ready_at TEXT;
ALTER TABLE order_lines ADD COLUMN served_at TEXT;
ALTER TABLE order_lines ADD COLUMN cancel_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_order_lines_kitchen_status ON order_lines(order_id, kitchen_status);
