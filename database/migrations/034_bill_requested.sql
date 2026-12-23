-- "Request bill" is an explicit waiter action, separate from printing the bill.
ALTER TABLE table_orders ADD COLUMN bill_requested_at TEXT;
