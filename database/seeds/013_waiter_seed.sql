-- Waiters read the menu to take orders; they still cannot edit it.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'menu.view'
WHERE r.key IN ('waiter', 'captain');
