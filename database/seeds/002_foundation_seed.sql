INSERT OR IGNORE INTO roles (key, name, description) VALUES
  ('owner', 'Owner / Director', 'Full access to every application area'),
  ('branch_manager', 'Branch Manager', 'Manages one branch and its staff'),
  ('cashier', 'Cashier', 'Handles billing and payments'),
  ('captain', 'Captain / Head Waiter', 'Coordinates service staff and tables'),
  ('waiter', 'Waiter', 'Serves customers and records orders'),
  ('kitchen_staff', 'Kitchen Staff / Chef', 'Prepares and tracks kitchen items'),
  ('bartender', 'Bartender', 'Prepares and serves drinks'),
  ('storekeeper', 'Storekeeper', 'Manages stock and supplies'),
  ('accountant', 'Accountant', 'Reviews financial records and reports'),
  ('delivery_rider', 'Delivery Rider', 'Handles outbound deliveries'),
  ('system_admin', 'System Administrator', 'Manages technical system configuration');

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('app.access', 'Open the application'),
  ('users.view', 'View users'),
  ('users.manage', 'Create and update users'),
  ('roles.manage', 'Manage roles and permissions'),
  ('features.manage', 'Enable or disable optional features'),
  ('settings.view', 'View system settings'),
  ('settings.manage', 'Change system settings'),
  ('audit.view', 'View audit logs'),
  ('backup.create', 'Create database backups'),
  ('backup.restore', 'Restore database backups');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN (
  'app.access', 'users.view', 'users.manage', 'roles.manage', 'features.manage',
  'settings.view', 'settings.manage', 'audit.view', 'backup.create',
  'backup.restore', 'staff.view', 'branches.view'
)
WHERE r.key IN ('owner', 'system_admin');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('app.access', 'users.view', 'settings.view', 'audit.view', 'backup.create')
WHERE r.key = 'branch_manager';

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key IN ('app.access', 'settings.view')
WHERE r.key = 'accountant';

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.key = 'app.access'
WHERE r.key IN ('cashier', 'captain', 'waiter', 'kitchen_staff', 'bartender', 'storekeeper', 'delivery_rider');

INSERT OR IGNORE INTO feature_definitions (key, name, classification, enabled, dependencies_json) VALUES
  ('foundation', 'Application Foundation', 'CORE', 1, '[]'),
  ('auth', 'Authentication', 'CORE', 1, '["foundation"]'),
  ('rbac', 'Roles and Permissions', 'CORE', 1, '["auth"]'),
  ('settings', 'System Settings', 'CORE', 1, '["foundation"]'),
  ('audit', 'Audit Logs', 'CORE', 1, '["foundation"]'),
  ('feature_flags', 'Feature Flags', 'CORE', 1, '["foundation"]'),
  ('localization', 'Localization', 'OPTIONAL', 0, '["settings"]'),
  ('taxes', 'Tax Configuration', 'OPTIONAL', 0, '["settings"]'),
  ('service_charge', 'Service Charge', 'OPTIONAL', 0, '["settings"]'),
  ('cash_rounding', 'Cash Rounding', 'OPTIONAL', 0, '["taxes"]'),
  ('backup', 'Local Backup', 'OPTIONAL', 0, '["settings"]'),
  ('multi_branch', 'Multiple Branches', 'OPTIONAL', 0, '["settings"]');

INSERT OR IGNORE INTO preset_definitions (key, name, description) VALUES
  ('kade', 'Kade', 'Small neighbourhood shop'),
  ('cafe', 'Café', 'Coffee house with light meals'),
  ('bakery', 'Bakery', 'Bakery and takeaway counter'),
  ('family_restaurant', 'Family Restaurant', 'Casual dine-in restaurant'),
  ('fine_dining', 'Fine Dining', 'Premium dine-in service'),
  ('bar', 'Bar', 'Drinks-focused venue'),
  ('hotel_restaurant', 'Hotel Restaurant', 'Hotel with full service'),
  ('chain', 'Chain', 'Multiple branches under one owner');

INSERT OR IGNORE INTO preset_features (preset_key, feature_key) VALUES
  ('kade', 'localization'), ('kade', 'taxes'), ('kade', 'cash_rounding'),
  ('cafe', 'localization'), ('cafe', 'taxes'), ('cafe', 'service_charge'),
  ('bakery', 'localization'), ('bakery', 'taxes'),
  ('family_restaurant', 'localization'), ('family_restaurant', 'taxes'),
  ('family_restaurant', 'service_charge'), ('family_restaurant', 'cash_rounding'),
  ('fine_dining', 'localization'), ('fine_dining', 'taxes'),
  ('fine_dining', 'service_charge'), ('fine_dining', 'multi_branch'),
  ('bar', 'localization'), ('bar', 'taxes'), ('bar', 'service_charge'), ('bar', 'cash_rounding'),
  ('hotel_restaurant', 'localization'), ('hotel_restaurant', 'taxes'),
  ('hotel_restaurant', 'service_charge'), ('hotel_restaurant', 'cash_rounding'),
  ('hotel_restaurant', 'backup'), ('hotel_restaurant', 'multi_branch'),
  ('chain', 'localization'), ('chain', 'taxes'), ('chain', 'service_charge'),
  ('chain', 'backup'), ('chain', 'multi_branch');

INSERT OR IGNORE INTO settings (key, value_json) VALUES
  ('restaurant.name', '"My Restaurant"'),
  ('restaurant.details', '{}'),
  ('branch.name', '"Main Branch"'),
  ('branch.code', '"BR1"'),
  ('terminal.id', '"TERM-01"'),
  ('localization.language', '"en"'),
  ('localization.currency', '"LKR"'),
  ('localization.dateFormat', '"DD/MM/YYYY"'),
  ('localization.timezone', '"Asia/Colombo"'),
  ('billing.taxEnabled', 'true'),
  ('billing.taxRate', '8'),
  ('billing.serviceChargeEnabled', 'true'),
  ('billing.serviceChargeRate', '10'),
  ('billing.cashRounding', '"none"'),
  ('system.backupLocation', '""');
