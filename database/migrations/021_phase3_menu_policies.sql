-- Phase 3: real branch menu, branch policy switches and head-office staff.
-- These tables/columns are local to the branch PC. Head-office values arrive by
-- pull and are written while sync_state.applying = 1.

ALTER TABLE product_categories ADD COLUMN origin_branch_uid TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN origin_branch_uid TEXT NOT NULL DEFAULT '';

-- Head-office accounts are pulled with their scrypt hash/salt. Local accounts
-- keep origin = 'branch'. A local username clash is renamed and flagged.
ALTER TABLE users ADD COLUMN origin TEXT NOT NULL DEFAULT 'branch';
ALTER TABLE users ADD COLUMN origin_branch_uid TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN rename_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN pending_username TEXT;
ALTER TABLE users ADD COLUMN role_keys_json TEXT NOT NULL DEFAULT '[]';

UPDATE users
   SET role_keys_json = COALESCE((
     SELECT json_group_array(r.key)
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = users.id
   ), '[]')
 WHERE role_keys_json = '[]';

-- Sold-out flags and local price overrides are branch-owned (uploaded).
CREATE TABLE IF NOT EXISTS branch_product_state (
  uid TEXT PRIMARY KEY,
  product_uid TEXT NOT NULL UNIQUE,
  is_sold_out INTEGER NOT NULL DEFAULT 0 CHECK (is_sold_out IN (0, 1)),
  price_override_cents INTEGER
);

CREATE TRIGGER IF NOT EXISTS trg_branch_product_state_sync_ins AFTER INSERT ON branch_product_state
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('branch_product_state', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_branch_product_state_sync_upd AFTER UPDATE ON branch_product_state
WHEN NEW.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('branch_product_state', NEW.uid, 'upsert'); END;
CREATE TRIGGER IF NOT EXISTS trg_branch_product_state_sync_del AFTER DELETE ON branch_product_state
WHEN OLD.uid IS NOT NULL AND (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN INSERT INTO sync_outbox (table_name, row_uid, op) VALUES ('branch_product_state', OLD.uid, 'delete'); END;

-- Effective policy switches sent down by head office.
CREATE TABLE IF NOT EXISTS branch_policies (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);

-- Head-office tax/service-charge/rounding values live separately so branch
-- overrides can be ignored (and kept) when billing.overrideRates is off.
CREATE TABLE IF NOT EXISTS head_office_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Local mirror of per-branch optional feature switches from head office.
CREATE TABLE IF NOT EXISTS branch_features (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_products_origin_branch ON products(origin_branch_uid);
CREATE INDEX IF NOT EXISTS idx_product_categories_origin_branch ON product_categories(origin_branch_uid);
CREATE INDEX IF NOT EXISTS idx_users_origin ON users(origin);
CREATE INDEX IF NOT EXISTS idx_branch_product_state_product ON branch_product_state(product_uid);
