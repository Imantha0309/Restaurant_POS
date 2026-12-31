-- Staff feature: seed default job positions.
-- These are job titles (e.g. Cashier, Waiter) that staff records reference.
INSERT OR IGNORE INTO positions (name, description, sort_order) VALUES
  ('Branch Manager', 'Manages branch operations and staff', 1),
  ('Assistant Manager', 'Assists the branch manager', 2),
  ('Cashier', 'Handles billing and payments', 3),
  ('Waiter', 'Serves customers and takes orders', 4),
  ('Kitchen Staff', 'Prepares food in the kitchen', 5),
  ('Chef', 'Leads kitchen food preparation', 6),
  ('Supervisor', 'Supervises shift operations', 7),
  ('Accountant', 'Reviews financial records', 8),
  ('Receptionist', 'Handles front desk and reservations', 9);
