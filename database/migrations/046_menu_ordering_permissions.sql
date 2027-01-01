-- Menu & Ordering: cashiers, waiters and captains must see the ordering screen.
-- Existing databases may have skipped the waiter seed or the earlier cashier
-- migration, so grant only the read permission here. No management rights.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'menu.view'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager', 'cashier', 'waiter', 'captain');
