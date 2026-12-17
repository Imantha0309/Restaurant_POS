-- Staff directory: positions, staff and per-weekday availability shifts.
-- Local-only feature (like inventory items): no sync outbox entries.

-- Job positions (e.g. Waiter, Cook, Cashier). Staff reference a position.
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_positions_name ON positions(name);
CREATE INDEX IF NOT EXISTS idx_positions_sort ON positions(sort_order);

CREATE TRIGGER IF NOT EXISTS trg_positions_uid AFTER INSERT ON positions WHEN NEW.uid IS NULL
BEGIN
  UPDATE positions SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
END;

-- Backfill uids defensively (should be no-op on fresh create).
UPDATE positions SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;

-- Staff working at the branch (name, contact, position, branch, active flag).
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT NOT NULL DEFAULT '',
  position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL,
  branch TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_staff_name ON staff(name);
CREATE INDEX IF NOT EXISTS idx_staff_position ON staff(position_id);
CREATE INDEX IF NOT EXISTS idx_staff_branch ON staff(branch);
-- Partial unique index: several staff may have no email, but two staff may
-- not share the same (non-null) email.
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_email ON staff(email) WHERE email IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_staff_uid AFTER INSERT ON staff WHEN NEW.uid IS NULL
BEGIN
  UPDATE staff SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
END;

UPDATE staff SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;

-- One availability shift per staff per weekday (day_of_week: 0 = Monday ... 6 = Sunday).
CREATE TABLE IF NOT EXISTS staff_availability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week IN (0, 1, 2, 3, 4, 5, 6)),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (staff_id, day_of_week)
);

CREATE INDEX IF NOT EXISTS idx_staff_availability_staff ON staff_availability(staff_id);

CREATE TRIGGER IF NOT EXISTS trg_staff_availability_uid AFTER INSERT ON staff_availability WHEN NEW.uid IS NULL
BEGIN
  UPDATE staff_availability SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
END;

UPDATE staff_availability SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;

-- Permissions for the staff feature (role grants live in a seed).
INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('staff.view', 'View staff, positions and availability'),
  ('staff.manage', 'Create, edit and remove staff, positions and availability');
