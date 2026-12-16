-- 001_sync_schema.sql
-- Cloud sync schema. Branch-owned records are identified by uid and scoped by branch_id.
-- No foreign keys between synced business tables so records can arrive in any order.

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branch_codes (
  code_hash TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branch_tokens (
  token_hash TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_branch_tokens_branch ON branch_tokens(branch_id);
CREATE INDEX IF NOT EXISTS idx_branch_codes_branch ON branch_codes(branch_id);

CREATE TABLE IF NOT EXISTS sync_batches (
  branch_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  acked_seq BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, batch_id)
);

-- ===== Synced branch tables (uid is global row id) =====

CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  username TEXT,
  full_name TEXT,
  password_hash TEXT,
  password_salt TEXT,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_users_branch_created ON users(branch_id, received_at);

CREATE TABLE IF NOT EXISTS zones (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  key TEXT,
  name TEXT,
  description TEXT,
  sort_order INTEGER,
  is_archived BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_zones_branch_created ON zones(branch_id, received_at);

CREATE TABLE IF NOT EXISTS product_categories (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  key TEXT,
  name TEXT,
  description TEXT,
  sort_order INTEGER,
  is_archived BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_product_categories_branch_created ON product_categories(branch_id, received_at);

CREATE TABLE IF NOT EXISTS products (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  product_category_uid TEXT,
  sku TEXT,
  name TEXT,
  description TEXT,
  price_cents BIGINT,
  cost_price_cents BIGINT,
  image_ref TEXT,
  badge TEXT,
  tags_json JSONB,
  modifiers_json JSONB,
  is_available BOOLEAN,
  stock_tracked BOOLEAN,
  stock_qty DOUBLE PRECISION,
  is_archived BOOLEAN,
  sort_order INTEGER,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_products_branch_created ON products(branch_id, received_at);

CREATE TABLE IF NOT EXISTS inventory_items (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sku TEXT,
  name TEXT,
  category TEXT,
  unit TEXT,
  stock_tracked BOOLEAN,
  stock_qty DOUBLE PRECISION,
  reorder_level DOUBLE PRECISION,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_inventory_items_branch_created ON inventory_items(branch_id, received_at);

CREATE TABLE IF NOT EXISTS customers (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  name TEXT,
  phone TEXT,
  email TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_customers_branch_created ON customers(branch_id, received_at);

CREATE TABLE IF NOT EXISTS dining_tables (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  zone_uid TEXT,
  waiter_user_uid TEXT,
  active_reservation_uid TEXT,
  number TEXT,
  shape TEXT,
  seats INTEGER,
  status TEXT,
  x DOUBLE PRECISION,
  y DOUBLE PRECISION,
  width DOUBLE PRECISION,
  height DOUBLE PRECISION,
  waiter_name TEXT,
  guests INTEGER,
  occupancy_started_at TIMESTAMPTZ,
  last_order_at TIMESTAMPTZ,
  min_charge_cents BIGINT,
  notes TEXT,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_dining_tables_branch_created ON dining_tables(branch_id, received_at);

CREATE TABLE IF NOT EXISTS waiter_sections (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_uid TEXT,
  zone_uid TEXT,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_waiter_sections_branch_created ON waiter_sections(branch_id, received_at);

CREATE TABLE IF NOT EXISTS reservations (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_uid TEXT,
  table_uid TEXT,
  preferred_zone_uid TEXT,
  reservation_at TIMESTAMPTZ,
  guests INTEGER,
  status TEXT,
  payment_status TEXT,
  notes TEXT,
  special_requests TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_reservations_branch_created ON reservations(branch_id, received_at);

CREATE TABLE IF NOT EXISTS table_orders (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  order_no TEXT,
  table_uid TEXT,
  customer_uid TEXT,
  reservation_uid TEXT,
  merged_into_order_uid TEXT,
  order_type TEXT,
  status TEXT,
  payment_status TEXT,
  payment_method TEXT,
  cashier_name TEXT,
  discount_amount_cents BIGINT,
  service_charge_cents BIGINT,
  tax_amount_cents BIGINT,
  note TEXT,
  is_split BOOLEAN,
  bill_printed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_table_orders_branch_created ON table_orders(branch_id, received_at);

CREATE TABLE IF NOT EXISTS order_lines (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  order_uid TEXT,
  name TEXT,
  unit_price_cents BIGINT,
  quantity INTEGER,
  modifier TEXT,
  image_ref TEXT,
  sort_order INTEGER
);
CREATE INDEX IF NOT EXISTS idx_order_lines_branch_created ON order_lines(branch_id, received_at);

CREATE TABLE IF NOT EXISTS table_merges (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  merge_no TEXT,
  primary_table_uid TEXT,
  order_uid TEXT,
  status TEXT,
  created_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_table_merges_branch_created ON table_merges(branch_id, received_at);

CREATE TABLE IF NOT EXISTS table_merge_members (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  merge_uid TEXT,
  table_uid TEXT
);
CREATE INDEX IF NOT EXISTS idx_table_merge_members_branch_created ON table_merge_members(branch_id, received_at);

CREATE TABLE IF NOT EXISTS bill_splits (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  split_no TEXT,
  order_uid TEXT,
  customer_label TEXT,
  amount_cents BIGINT,
  status TEXT,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_bill_splits_branch_created ON bill_splits(branch_id, received_at);

CREATE TABLE IF NOT EXISTS bill_split_lines (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  split_uid TEXT,
  order_line_uid TEXT,
  quantity INTEGER,
  amount_cents BIGINT
);
CREATE INDEX IF NOT EXISTS idx_bill_split_lines_branch_created ON bill_split_lines(branch_id, received_at);

CREATE TABLE IF NOT EXISTS pos_sales (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  receipt_no TEXT,
  barcode TEXT,
  order_type TEXT,
  payment_method TEXT,
  payment_status TEXT,
  subtotal_cents BIGINT,
  service_charge_cents BIGINT,
  tax_amount_cents BIGINT,
  discount_amount_cents BIGINT,
  total_cents BIGINT,
  tendered_amount_cents BIGINT,
  change_amount_cents BIGINT,
  payment_reference TEXT,
  terminal_id TEXT,
  cashier_user_uid TEXT,
  cashier_name TEXT,
  note TEXT,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pos_sales_branch_created ON pos_sales(branch_id, received_at);

CREATE TABLE IF NOT EXISTS pos_sale_lines (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sale_uid TEXT,
  product_uid TEXT,
  name TEXT,
  unit_price_cents BIGINT,
  quantity INTEGER,
  modifiers_json JSONB,
  line_total_cents BIGINT,
  sort_order INTEGER
);
CREATE INDEX IF NOT EXISTS idx_pos_sale_lines_branch_created ON pos_sale_lines(branch_id, received_at);

CREATE TABLE IF NOT EXISTS table_activity (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  table_uid TEXT,
  order_uid TEXT,
  actor_user_uid TEXT,
  action TEXT,
  from_status TEXT,
  to_status TEXT,
  detail_json JSONB,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_table_activity_branch_created ON table_activity(branch_id, received_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_user_uid TEXT,
  action TEXT,
  module TEXT,
  record_ref TEXT,
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_branch_created ON audit_logs(branch_id, received_at);
