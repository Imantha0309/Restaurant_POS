-- The live operations home is for the people running the branch.
INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('operations.view', 'View the live operations dashboard');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'operations.view'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager');
