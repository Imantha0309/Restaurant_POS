-- Complete RBAC: branch assignment for every employee, custom role state,
-- richer audit entries and branch ownership of business records.

-- Employee profile and branch assignment on users.
ALTER TABLE users ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN employee_id TEXT;
ALTER TABLE users ADD COLUMN employment_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN profile_image TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id
  ON users(employee_id) WHERE employee_id IS NOT NULL AND employee_id <> '';
CREATE INDEX IF NOT EXISTS idx_users_branch_id ON users(branch_id);
CREATE INDEX IF NOT EXISTS idx_users_employment_status ON users(employment_status);

-- A user may be assigned to more than one branch. The primary branch also
-- lives on users.branch_id for fast checks.
CREATE TABLE IF NOT EXISTS user_branch_assignments (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, branch_id)
);
CREATE INDEX IF NOT EXISTS idx_user_branch_assignments_branch
  ON user_branch_assignments(branch_id);

-- Custom roles: system roles are protected, custom roles can be edited,
-- duplicated, activated or deleted when unassigned.
ALTER TABLE roles ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE roles ADD COLUMN updated_at TEXT;

-- Branch details.
ALTER TABLE branches ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE branches ADD COLUMN phone TEXT NOT NULL DEFAULT '';
ALTER TABLE branches ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;

-- Branch ownership of business records.
ALTER TABLE pos_sales ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE table_orders ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE refunds ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE inventory_items ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_pos_sales_branch ON pos_sales(branch_id);
CREATE INDEX IF NOT EXISTS idx_table_orders_branch ON table_orders(branch_id);
CREATE INDEX IF NOT EXISTS idx_refunds_branch ON refunds(branch_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_branch ON inventory_items(branch_id);

-- Audit entries carry the branch and extra context.
ALTER TABLE audit_logs ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE audit_logs ADD COLUMN context_json TEXT;
CREATE INDEX IF NOT EXISTS idx_audit_branch ON audit_logs(branch_id);

-- Existing records belong to the first branch.
UPDATE pos_sales SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1) WHERE branch_id IS NULL;
UPDATE table_orders SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1) WHERE branch_id IS NULL;
UPDATE refunds SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1) WHERE branch_id IS NULL;
UPDATE inventory_items SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1) WHERE branch_id IS NULL;

-- Existing non-owner users are assigned to the first branch.
UPDATE users
   SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1)
 WHERE branch_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = users.id AND r.key IN ('owner', 'system_admin')
   );

INSERT OR IGNORE INTO user_branch_assignments (user_id, branch_id, is_primary)
SELECT id, branch_id, 1 FROM users WHERE branch_id IS NOT NULL;
