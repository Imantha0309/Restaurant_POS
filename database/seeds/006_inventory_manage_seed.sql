-- Grant stock management to the roles that need it. This is a seed because
-- roles are inserted by seeds, after all migrations have run.
INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('inventory.manage', 'Create, edit, remove and adjust inventory stock');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'inventory.manage'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager', 'storekeeper');
