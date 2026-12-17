-- Staff feature: feature flag and role grants.
-- Permissions (staff.view / staff.manage) are inserted by migration 020.

INSERT OR IGNORE INTO feature_definitions (key, name, classification, enabled, dependencies_json) VALUES
  ('staff', 'Staff Directory', 'OPTIONAL', 1, '["dashboard"]');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('staff.view', 'staff.manage')
WHERE r.key IN ('owner', 'system_admin', 'branch_manager');
