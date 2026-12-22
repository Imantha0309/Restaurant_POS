-- Branch directory (staff feature).
-- Stores registered branches so staff can be assigned to a specific branch.
-- Existing `staff.branch` text is retained for backward compatibility;
-- `branch_id` is the canonical link.

CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_branches_name ON branches(name);
CREATE INDEX IF NOT EXISTS idx_branches_code ON branches(code);

CREATE TRIGGER IF NOT EXISTS trg_branches_uid AFTER INSERT ON branches WHEN NEW.uid IS NULL
BEGIN
  UPDATE branches SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
END;

UPDATE branches SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;

-- Add branch_id foreign key to staff (nullable for backward compatibility).
ALTER TABLE staff ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_staff_branch_id ON staff(branch_id);

-- Pre-register the three standard branches.
INSERT OR IGNORE INTO branches (name, code) VALUES
  ('Main Branch', 'BR1'),
  ('Colombo Fort Branch', 'BR2'),
  ('Kandy Branch', 'BR3');
