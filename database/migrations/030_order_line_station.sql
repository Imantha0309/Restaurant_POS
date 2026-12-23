-- Station per order line, so the kitchen display can filter (hot, cold, beverages...).
-- Filled from the menu item's station when a line is added; older lines are 'kitchen'.

ALTER TABLE order_lines ADD COLUMN station TEXT NOT NULL DEFAULT 'kitchen';

CREATE INDEX IF NOT EXISTS idx_order_lines_station ON order_lines(order_id, station);
