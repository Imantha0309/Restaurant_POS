-- Phase 3: cloud head-office admin, pull stream and branch policy switches.

ALTER TABLE branches ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ;
-- Server-recorded pull cursor, so policy upload checks do not trust the client.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS pull_cursor BIGINT NOT NULL DEFAULT 0;

-- Every head-office or branch-originated change gets an increasing number.
-- branch_id NULL means the change is for every branch (global menu/settings).
CREATE TABLE IF NOT EXISTS sync_changes (
  seq BIGSERIAL PRIMARY KEY,
  branch_id TEXT,
  kind TEXT NOT NULL,
  uid TEXT NOT NULL DEFAULT '',
  op TEXT NOT NULL DEFAULT 'upsert' CHECK (op IN ('upsert', 'delete')),
  data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_changes_branch_seq ON sync_changes(branch_id, seq);
CREATE INDEX IF NOT EXISTS idx_sync_changes_seq ON sync_changes(seq);

-- Branch-owned sold-out/price override mirror (uploaded by the branch).
CREATE TABLE IF NOT EXISTS branch_product_state (
  uid TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  product_uid TEXT,
  is_sold_out BOOLEAN,
  price_override_cents BIGINT
);
CREATE INDEX IF NOT EXISTS idx_branch_product_state_branch ON branch_product_state(branch_id);
CREATE INDEX IF NOT EXISTS idx_branch_product_state_product ON branch_product_state(product_uid);

ALTER TABLE product_categories ADD COLUMN IF NOT EXISTS origin_branch_uid TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS origin_branch_uid TEXT NOT NULL DEFAULT '';

ALTER TABLE users ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'head_office';
ALTER TABLE users ADD COLUMN IF NOT EXISTS origin_branch_uid TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS role_keys_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS policy_defaults (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL
);

INSERT INTO policy_defaults (key, enabled) VALUES
  ('menu.markSoldOut', TRUE),
  ('menu.addLocalItems', FALSE),
  ('menu.editLocalItems', FALSE),
  ('menu.overridePrices', FALSE),
  ('staff.manageLocal', TRUE),
  ('billing.overrideRates', FALSE),
  ('features.manageLocal', FALSE)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS branch_policies (
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  enabled BOOLEAN NOT NULL,
  PRIMARY KEY (branch_id, key)
);

CREATE TABLE IF NOT EXISTS branch_features (
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  enabled BOOLEAN NOT NULL,
  PRIMARY KEY (branch_id, key)
);

CREATE TABLE IF NOT EXISTS head_office_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Default tax/service/rounding values used until the owner changes them.
INSERT INTO head_office_settings (key, value_json) VALUES
  ('billing.taxEnabled', 'true'::jsonb),
  ('billing.taxRate', '8'::jsonb),
  ('billing.serviceChargeEnabled', 'true'::jsonb),
  ('billing.serviceChargeRate', '10'::jsonb),
  ('billing.cashRounding', '"none"'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Web admin accounts and sessions.
CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id TEXT,
  actor_username TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_admin_audit_entity ON admin_audit_logs(entity, entity_id);

-- Repeated failed sign-in tracking (5 failures within 15 minutes locks the username).
CREATE TABLE IF NOT EXISTS admin_login_failures (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  failed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_login_failures_username ON admin_login_failures(username, failed_at);

-- Report indexes.
CREATE INDEX IF NOT EXISTS idx_pos_sales_branch_created ON pos_sales(branch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pos_sales_payment ON pos_sales(branch_id, payment_method);
CREATE INDEX IF NOT EXISTS idx_pos_sales_receipt ON pos_sales(receipt_no);
CREATE INDEX IF NOT EXISTS idx_pos_sale_lines_sale ON pos_sale_lines(sale_uid);
CREATE INDEX IF NOT EXISTS idx_pos_sale_lines_product ON pos_sale_lines(product_uid);
CREATE INDEX IF NOT EXISTS idx_products_branch_name ON products(branch_id, name);
CREATE INDEX IF NOT EXISTS idx_users_branch_username ON users(branch_id, username);
