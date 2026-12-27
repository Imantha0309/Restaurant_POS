-- Covers the per-customer order count and last-order date in the tables snapshot.
CREATE INDEX IF NOT EXISTS idx_table_orders_customer_totals
  ON table_orders(customer_id, completed_at, created_at);

-- Latest few reservations per customer.
CREATE INDEX IF NOT EXISTS idx_reservations_customer
  ON reservations(customer_id, reservation_at, id);
