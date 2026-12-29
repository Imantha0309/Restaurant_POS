-- Financial completion permissions.
--
-- `shifts.review` lets branch managers review closed-shift discrepancies.
-- Owner and system administrator already receive every permission via seed
-- 040's cross join, but this seed is additive per filename so installs that
-- already ran 040 still receive the new key.

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('shifts.review', 'Review closed cashier shifts and discrepancies');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.key IN ('owner', 'system_admin');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = 'shifts.review'
WHERE r.key = 'branch_manager';
