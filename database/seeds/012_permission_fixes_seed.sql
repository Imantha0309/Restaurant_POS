-- Permission fixes: each role only reaches its own parts.

-- Kitchen staff run the kitchen display, not the dashboard.
DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE key = 'kitchen_staff')
  AND permission_id = (SELECT id FROM permissions WHERE key = 'dashboard.view');

-- Taking payment (including settling a table bill) belongs to the cashier,
-- manager and owner roles.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'payments.take'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager', 'cashier');

-- Printing a table bill only needs the billing-print permission.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'billing.print'
WHERE r.key IN ('owner', 'system_admin', 'branch_manager', 'cashier', 'waiter', 'captain');
