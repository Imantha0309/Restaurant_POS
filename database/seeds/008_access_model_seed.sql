-- Access model: action permissions from the role matrix in docs (Users and Access).
-- Role grants live in a seed because roles are inserted by seeds, after migrations.

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('orders.create', 'Create orders: dine-in, takeaway or delivery'),
  ('orders.view', 'View orders assigned to this waiter'),
  ('orders.edit_own', 'Edit own order lines and notes'),
  ('orders.send_to_kitchen', 'Send order lines to the kitchen'),
  ('payments.take', 'Take payment for an order'),
  ('orders.cancelSent', 'Cancel an item already sent to the kitchen'),
  ('refunds.issue', 'Issue refunds'),
  ('discount.apply', 'Apply discounts to an order'),
  ('kitchen.updateStatus', 'Change order status from the kitchen screen'),
  ('menu.markSoldOut', 'Mark menu items sold out'),
  ('reports.viewAll', 'View reports for all branches'),
  ('reports.viewBranch', 'View reports for the own branch'),
  ('reports.viewShift', 'View reports for the own shift');

-- Owner (and the technical administrator) may do everything.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN (
  'orders.create', 'payments.take', 'orders.cancelSent', 'refunds.issue',
  'discount.apply', 'kitchen.updateStatus', 'menu.markSoldOut',
  'reports.viewAll', 'reports.viewBranch', 'reports.viewShift'
)
WHERE r.key IN ('owner', 'system_admin');

-- Branch manager: runs the branch, but cannot edit the main menu.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN (
  'orders.create', 'payments.take', 'orders.cancelSent', 'refunds.issue',
  'discount.apply', 'kitchen.updateStatus', 'menu.markSoldOut',
  'users.manage', 'reports.viewBranch'
)
WHERE r.key = 'branch_manager';

-- Cashier: orders, payment, limited discounts, own-shift reports.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN (
  'orders.create', 'payments.take', 'discount.apply', 'reports.viewShift', 'reports.view'
)
WHERE r.key = 'cashier';

-- Waiter: creates orders, views own orders, edits own lines, sends to kitchen.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('orders.create', 'orders.view', 'orders.edit_own', 'orders.send_to_kitchen')
WHERE r.key = 'waiter';

-- Kitchen: updates kitchen status and marks items sold out.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('kitchen.updateStatus', 'menu.markSoldOut')
WHERE r.key IN ('kitchen_staff', 'bartender');
