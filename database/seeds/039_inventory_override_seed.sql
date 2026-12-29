-- Permission for explicitly authorized stock shortage overrides and manual
-- restoration of a previously deducted sale. Applied as a new seed so existing
-- installations receive it without touching already-applied seed files.
INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('inventory.override', 'Override stock shortages and manually restore deducted stock');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'inventory.override'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager');
