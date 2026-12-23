-- A POS "Send to Kitchen" creates a kitchen ticket: a table order with no
-- table, marked so it never shows up as an open bill on Orders or the
-- operations dashboard. The KDS closes it when the food is handed over.

ALTER TABLE table_orders ADD COLUMN is_kitchen_ticket INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_table_orders_kitchen_ticket ON table_orders(is_kitchen_ticket);
