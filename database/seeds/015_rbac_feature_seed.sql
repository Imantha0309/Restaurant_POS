-- RBAC UI feature flag. Keeps the Roles/Employees screens behind a feature,
-- like other modules. Core to the access system, so it is enabled by default.

INSERT OR IGNORE INTO feature_definitions (key, name, classification, enabled, dependencies_json) VALUES
  ('rbac', 'Roles & Permissions', 'CORE', 1, '["foundation"]');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('roles.view', 'users.view')
WHERE r.key IN ('owner', 'system_admin', 'branch_manager');
