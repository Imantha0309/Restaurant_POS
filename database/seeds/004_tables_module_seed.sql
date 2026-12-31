-- Persisted starter data for the Tables & Floor Plan module.
-- Productive data only: one default dining zone plus the permissions the
-- module guards on. Demo customers, tables, orders and activity live in
-- database/seeds-demo/.

INSERT OR IGNORE INTO zones (key, name, description, sort_order) VALUES
  ('main_dining', 'Main Dining', 'Primary dining room', 1);

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('tables.manage', 'Create, edit and manage restaurant tables and floor layout'),
  ('tables.operate', 'Open and operate table orders for service'),
  ('reservations.manage', 'Create and assign table reservations'),
  ('billing.reopen', 'Reopen a completed table order'),
  ('billing.print', 'Print table bills and receipts');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('tables.manage', 'reservations.manage', 'billing.reopen', 'billing.print')
WHERE r.key IN ('owner', 'system_admin');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('tables.manage', 'reservations.manage', 'billing.print')
WHERE r.key = 'branch_manager';

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('tables.manage', 'reservations.manage', 'billing.print')
WHERE r.key = 'captain';

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('reservations.manage', 'billing.print', 'tables.operate')
WHERE r.key IN ('waiter', 'cashier');
