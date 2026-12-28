-- Granular module permissions for role and permission management.
-- Existing keys are kept; new keys cover modules that had no fine-grained
-- permission before. The owner and technical administrator get every key.

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('dashboard.view', 'View the dashboard'),
  ('dashboard.export', 'Export dashboard data'),
  ('branches.view', 'View branches'),
  ('branches.manage', 'Create, edit, activate and deactivate branches'),
  ('users.view', 'View employees'),
  ('users.manage', 'Create and update employees'),
  ('staff.view', 'View staff directory, positions and availability'),
  ('staff.manage', 'Manage staff directory, positions and availability'),
  ('roles.view', 'View roles and permissions'),
  ('roles.manage', 'Create and edit roles and permissions'),
  ('menu.view', 'View the menu'),
  ('menu.manage', 'Create, edit and archive menu items'),
  ('menu.markSoldOut', 'Mark menu items sold out'),
  ('categories.view', 'View menu categories'),
  ('categories.manage', 'Create, edit and archive menu categories'),
  ('tables.view', 'View tables and floor plan'),
  ('tables.manage', 'Create, edit and manage tables and floor plan'),
  ('tables.operate', 'Open orders, change table status and run table service'),
  ('tables.assign_waiter', 'Assign or reassign a waiter to a table'),
  ('tables.modify_others', 'Modify tables assigned to another waiter'),
  ('reservations.manage', 'Create and manage table reservations'),
  ('orders.view', 'View orders'),
  ('orders.create', 'Create customer orders'),
  ('orders.cancelSent', 'Cancel or remove items already sent to the kitchen'),
  ('customers.view', 'View customers'),
  ('customers.manage', 'Create and edit customers'),
  ('delivery_platforms.view', 'View delivery platform orders'),
  ('delivery_platforms.manage', 'Manage delivery platform orders and settings'),
  ('kitchen.view', 'View kitchen tickets'),
  ('kitchen.updateStatus', 'Change food preparation status from the kitchen screen'),
  ('pos.access', 'Use POS billing'),
  ('billing.print', 'Print bills and receipts'),
  ('billing.reopen', 'Reopen a completed order'),
  ('payments.take', 'Take payments for orders'),
  ('refunds.issue', 'Request or issue refunds'),
  ('refunds.approve', 'Approve refunds'),
  ('discount.apply', 'Apply authorised discounts'),
  ('discount.approve', 'Approve discounts above the cashier limit'),
  ('inventory.view', 'View inventory'),
  ('inventory.manage', 'Create, edit, remove and adjust inventory'),
  ('suppliers.view', 'View suppliers'),
  ('suppliers.manage', 'Create and edit suppliers'),
  ('purchases.view', 'View purchases'),
  ('purchases.manage', 'Create and edit purchases'),
  ('expenses.view', 'View expenses'),
  ('expenses.manage', 'Create and edit expenses'),
  ('attendance.view', 'View attendance'),
  ('attendance.manage', 'Record and edit attendance'),
  ('shifts.view', 'View cashier shifts'),
  ('shifts.manage', 'Open and close cashier shifts'),
  ('reports.view', 'View reports and analytics'),
  ('reports.viewAll', 'View reports for all branches'),
  ('reports.viewBranch', 'View reports for the assigned branch'),
  ('reports.viewShift', 'View reports for the own shift'),
  ('reports.export', 'Export reports'),
  ('operations.view', 'View the live operations board'),
  ('cash.view', 'View cash management'),
  ('settings.view', 'View system settings'),
  ('settings.manage', 'Change system settings'),
  ('features.manage', 'Enable or disable optional features'),
  ('devices.manage', 'Manage paired devices'),
  ('backup.create', 'Create database backups'),
  ('backup.restore', 'Restore database backups'),
  ('audit.view', 'View audit logs'),
  ('audit.export', 'Export audit logs');

-- Owner and technical administrator can use every permission.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.key IN ('owner', 'system_admin');

-- Branch managers can read their branch list (branch mutations stay with owner).
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = 'branches.view'
WHERE r.key = 'branch_manager';
