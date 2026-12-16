-- Stock/inventory items (separate from menu products).
-- Supports add/edit/remove and quantity adjustments from the Inventory screen.

CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'pcs',
  stock_tracked INTEGER NOT NULL DEFAULT 1 CHECK (stock_tracked IN (0, 1)),
  stock_qty REAL NOT NULL DEFAULT 0,
  reorder_level REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inventory_items_name ON inventory_items(name);
CREATE INDEX IF NOT EXISTS idx_inventory_items_category ON inventory_items(category);
CREATE INDEX IF NOT EXISTS idx_inventory_items_tracked ON inventory_items(stock_tracked);

CREATE TRIGGER IF NOT EXISTS trg_inventory_items_uid AFTER INSERT ON inventory_items WHEN NEW.uid IS NULL
BEGIN
  UPDATE inventory_items SET uid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
END;

-- Backfill uids defensively (should be no-op on fresh create).
UPDATE inventory_items SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;

-- Permission for managing stock (view permission already exists from seeds).
-- Role grants live in a seed because roles are seeded after migrations.
INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('inventory.manage', 'Create, edit, remove and adjust inventory stock');
