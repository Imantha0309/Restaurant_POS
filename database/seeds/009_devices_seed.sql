-- Device registration permission. Role grants live in a seed because roles are
-- inserted by seeds, after migrations.

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('devices.manage', 'Create pairing codes, list devices and revoke them');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'devices.manage'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager');
