-- Cash Management permissions for shift and drawer operations.
--
-- Seed 014 introduced `shifts.view`, `shifts.manage` and `cash.view` but never
-- granted them to branch roles, and `cash.manage` did not exist. This seed is
-- additive and runs once per install (including installs that already applied
-- 014) because seed_history is keyed by filename.

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('cash.manage', 'Open/close shifts and record cash movements');

-- Owner and technical administrator get every permission, including new ones.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.key IN ('owner', 'system_admin');

-- Branch managers run the drawer for their branch.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
  ON p.key IN ('shifts.view', 'shifts.manage', 'cash.view', 'cash.manage')
WHERE r.key = 'branch_manager';

-- Cashiers open/close their own shifts and record drawer movements.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
  ON p.key IN ('shifts.view', 'shifts.manage', 'cash.view', 'cash.manage')
WHERE r.key = 'cashier';
