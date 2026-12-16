-- Sync triggers for branch-owned tables (Phase 2.4).
-- Guard: skip when row has no uid, or when applying cloud data (sync_state.applying = 1).

-- users
CREATE TRIGGER IF NOT EXISTS trg_users_sync_ins AFTER INSERT ON users
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('users', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_users_sync_upd AFTER UPDATE ON users
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('users', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_users_sync_del AFTER DELETE ON users
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('users', OLD.uid, 'delete'); END;

-- zones
CREATE TRIGGER IF NOT EXISTS trg_zones_sync_ins AFTER INSERT ON zones
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('zones', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_zones_sync_upd AFTER UPDATE ON zones
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('zones', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_zones_sync_del AFTER DELETE ON zones
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('zones', OLD.uid, 'delete'); END;

-- dining_tables
CREATE TRIGGER IF NOT EXISTS trg_dining_tables_sync_ins AFTER INSERT ON dining_tables
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('dining_tables', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_dining_tables_sync_upd AFTER UPDATE ON dining_tables
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('dining_tables', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_dining_tables_sync_del AFTER DELETE ON dining_tables
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('dining_tables', OLD.uid, 'delete'); END;

-- waiter_sections
CREATE TRIGGER IF NOT EXISTS trg_waiter_sections_sync_ins AFTER INSERT ON waiter_sections
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('waiter_sections', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_waiter_sections_sync_upd AFTER UPDATE ON waiter_sections
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('waiter_sections', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_waiter_sections_sync_del AFTER DELETE ON waiter_sections
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('waiter_sections', OLD.uid, 'delete'); END;

-- product_categories
CREATE TRIGGER IF NOT EXISTS trg_product_categories_sync_ins AFTER INSERT ON product_categories
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('product_categories', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_product_categories_sync_upd AFTER UPDATE ON product_categories
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('product_categories', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_product_categories_sync_del AFTER DELETE ON product_categories
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('product_categories', OLD.uid, 'delete'); END;

-- products
CREATE TRIGGER IF NOT EXISTS trg_products_sync_ins AFTER INSERT ON products
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('products', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_products_sync_upd AFTER UPDATE ON products
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('products', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_products_sync_del AFTER DELETE ON products
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('products', OLD.uid, 'delete'); END;

-- inventory_items
CREATE TRIGGER IF NOT EXISTS trg_inventory_items_sync_ins AFTER INSERT ON inventory_items
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('inventory_items', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_inventory_items_sync_upd AFTER UPDATE ON inventory_items
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('inventory_items', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_inventory_items_sync_del AFTER DELETE ON inventory_items
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('inventory_items', OLD.uid, 'delete'); END;

-- customers
CREATE TRIGGER IF NOT EXISTS trg_customers_sync_ins AFTER INSERT ON customers
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('customers', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_customers_sync_upd AFTER UPDATE ON customers
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('customers', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_customers_sync_del AFTER DELETE ON customers
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('customers', OLD.uid, 'delete'); END;

-- reservations
CREATE TRIGGER IF NOT EXISTS trg_reservations_sync_ins AFTER INSERT ON reservations
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('reservations', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_reservations_sync_upd AFTER UPDATE ON reservations
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('reservations', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_reservations_sync_del AFTER DELETE ON reservations
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('reservations', OLD.uid, 'delete'); END;

-- table_orders
CREATE TRIGGER IF NOT EXISTS trg_table_orders_sync_ins AFTER INSERT ON table_orders
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_orders', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_orders_sync_upd AFTER UPDATE ON table_orders
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_orders', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_orders_sync_del AFTER DELETE ON table_orders
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_orders', OLD.uid, 'delete'); END;

-- order_lines
CREATE TRIGGER IF NOT EXISTS trg_order_lines_sync_ins AFTER INSERT ON order_lines
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('order_lines', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_order_lines_sync_upd AFTER UPDATE ON order_lines
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('order_lines', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_order_lines_sync_del AFTER DELETE ON order_lines
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('order_lines', OLD.uid, 'delete'); END;

-- table_merges
CREATE TRIGGER IF NOT EXISTS trg_table_merges_sync_ins AFTER INSERT ON table_merges
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_merges', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_merges_sync_upd AFTER UPDATE ON table_merges
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_merges', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_merges_sync_del AFTER DELETE ON table_merges
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_merges', OLD.uid, 'delete'); END;

-- table_merge_members
CREATE TRIGGER IF NOT EXISTS trg_table_merge_members_sync_ins AFTER INSERT ON table_merge_members
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_merge_members', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_merge_members_sync_upd AFTER UPDATE ON table_merge_members
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_merge_members', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_merge_members_sync_del AFTER DELETE ON table_merge_members
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_merge_members', OLD.uid, 'delete'); END;

-- bill_splits
CREATE TRIGGER IF NOT EXISTS trg_bill_splits_sync_ins AFTER INSERT ON bill_splits
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('bill_splits', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_bill_splits_sync_upd AFTER UPDATE ON bill_splits
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('bill_splits', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_bill_splits_sync_del AFTER DELETE ON bill_splits
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('bill_splits', OLD.uid, 'delete'); END;

-- bill_split_lines
CREATE TRIGGER IF NOT EXISTS trg_bill_split_lines_sync_ins AFTER INSERT ON bill_split_lines
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('bill_split_lines', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_bill_split_lines_sync_upd AFTER UPDATE ON bill_split_lines
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('bill_split_lines', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_bill_split_lines_sync_del AFTER DELETE ON bill_split_lines
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('bill_split_lines', OLD.uid, 'delete'); END;

-- pos_sales
CREATE TRIGGER IF NOT EXISTS trg_pos_sales_sync_ins AFTER INSERT ON pos_sales
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('pos_sales', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_pos_sales_sync_upd AFTER UPDATE ON pos_sales
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('pos_sales', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_pos_sales_sync_del AFTER DELETE ON pos_sales
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('pos_sales', OLD.uid, 'delete'); END;

-- pos_sale_lines
CREATE TRIGGER IF NOT EXISTS trg_pos_sale_lines_sync_ins AFTER INSERT ON pos_sale_lines
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('pos_sale_lines', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_pos_sale_lines_sync_upd AFTER UPDATE ON pos_sale_lines
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('pos_sale_lines', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_pos_sale_lines_sync_del AFTER DELETE ON pos_sale_lines
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('pos_sale_lines', OLD.uid, 'delete'); END;

-- table_activity
CREATE TRIGGER IF NOT EXISTS trg_table_activity_sync_ins AFTER INSERT ON table_activity
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_activity', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_activity_sync_upd AFTER UPDATE ON table_activity
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_activity', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_table_activity_sync_del AFTER DELETE ON table_activity
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('table_activity', OLD.uid, 'delete'); END;

-- audit_logs
CREATE TRIGGER IF NOT EXISTS trg_audit_logs_sync_ins AFTER INSERT ON audit_logs
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('audit_logs', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_audit_logs_sync_upd AFTER UPDATE ON audit_logs
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('audit_logs', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_audit_logs_sync_del AFTER DELETE ON audit_logs
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('audit_logs', OLD.uid, 'delete'); END;

-- Backfill existing rows (one-time). This records current state for first sync.
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'users', uid, 'upsert' FROM users WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'zones', uid, 'upsert' FROM zones WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'dining_tables', uid, 'upsert' FROM dining_tables WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'waiter_sections', uid, 'upsert' FROM waiter_sections WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'product_categories', uid, 'upsert' FROM product_categories WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'products', uid, 'upsert' FROM products WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'inventory_items', uid, 'upsert' FROM inventory_items WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'customers', uid, 'upsert' FROM customers WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'reservations', uid, 'upsert' FROM reservations WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'table_orders', uid, 'upsert' FROM table_orders WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'order_lines', uid, 'upsert' FROM order_lines WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'table_merges', uid, 'upsert' FROM table_merges WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'table_merge_members', uid, 'upsert' FROM table_merge_members WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'bill_splits', uid, 'upsert' FROM bill_splits WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'bill_split_lines', uid, 'upsert' FROM bill_split_lines WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'pos_sales', uid, 'upsert' FROM pos_sales WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'pos_sale_lines', uid, 'upsert' FROM pos_sale_lines WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'table_activity', uid, 'upsert' FROM table_activity WHERE uid IS NOT NULL;
INSERT INTO sync_outbox (table_name, row_uid, op)
SELECT 'audit_logs', uid, 'upsert' FROM audit_logs WHERE uid IS NOT NULL;
