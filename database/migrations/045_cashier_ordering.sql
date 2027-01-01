-- Cashier Menu & Ordering: cashiers read the menu and see tables so they can
-- take orders. No management permissions are added.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('menu.view', 'tables.view')
WHERE r.key = 'cashier';
