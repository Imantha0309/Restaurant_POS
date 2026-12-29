-- Recipe-driven inventory deduction and append-only stock movement ledger.
--
-- Existing REAL quantity columns stay for compatibility with the renderer,
-- cloud sync column lists and older databases. New calculations use scaled
-- integer thousandths so repeated deductions do not drift with binary floats.
-- Conversion ratios are rational integers (numerator / denominator).
-- The ledger is local only; existing cloud sync table specs are unchanged.

ALTER TABLE inventory_items ADD COLUMN stock_qty_milli INTEGER NOT NULL DEFAULT 0;
UPDATE inventory_items SET stock_qty_milli = CAST(ROUND(stock_qty * 1000) AS INTEGER);

-- Keep the canonical scaled value correct for any direct SQL write that
-- changes the legacy REAL column without explicitly setting the scaled one.
CREATE TRIGGER IF NOT EXISTS trg_inventory_items_stock_insert
AFTER INSERT ON inventory_items
WHEN NEW.stock_qty_milli = 0 AND NEW.stock_qty <> 0
BEGIN
  UPDATE inventory_items
     SET stock_qty_milli = CAST(ROUND(NEW.stock_qty * 1000) AS INTEGER)
   WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_inventory_items_stock_update
AFTER UPDATE OF stock_qty ON inventory_items
WHEN NEW.stock_qty_milli = OLD.stock_qty_milli AND NEW.stock_qty <> OLD.stock_qty
BEGIN
  UPDATE inventory_items
     SET stock_qty_milli = CAST(ROUND(NEW.stock_qty * 1000) AS INTEGER)
   WHERE id = NEW.id;
END;

ALTER TABLE product_recipes ADD COLUMN quantity_milli INTEGER NOT NULL DEFAULT 0;
ALTER TABLE product_recipes ADD COLUMN unit TEXT;
UPDATE product_recipes SET quantity_milli = CAST(ROUND(quantity * 1000) AS INTEGER);

CREATE TRIGGER IF NOT EXISTS trg_product_recipes_qty_insert
AFTER INSERT ON product_recipes
WHEN NEW.quantity_milli = 0 AND NEW.quantity <> 0
BEGIN
  UPDATE product_recipes
     SET quantity_milli = CAST(ROUND(NEW.quantity * 1000) AS INTEGER)
   WHERE rowid = NEW.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_product_recipes_qty_update
AFTER UPDATE OF quantity ON product_recipes
WHEN NEW.quantity_milli = OLD.quantity_milli AND NEW.quantity <> OLD.quantity
BEGIN
  UPDATE product_recipes
     SET quantity_milli = CAST(ROUND(NEW.quantity * 1000) AS INTEGER)
   WHERE rowid = NEW.rowid;
END;

-- Links an order line to the menu product that supplies its recipe.
-- Custom or legacy lines keep NULL and do not trigger deduction.
ALTER TABLE order_lines ADD COLUMN product_id INTEGER REFERENCES products(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_order_lines_product ON order_lines(product_id);

-- Alternate recipe units for an inventory item. The item's `unit` is its base
-- stock unit; e.g. 1 g = 1000 / 1000000 kg, 1 dozen = 12 / 1 pcs.
CREATE TABLE IF NOT EXISTS inventory_unit_conversions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  unit TEXT NOT NULL,
  factor_num INTEGER NOT NULL CHECK (factor_num > 0),
  factor_den INTEGER NOT NULL CHECK (factor_den > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (inventory_item_id, unit)
);

CREATE INDEX IF NOT EXISTS idx_inventory_unit_conversions_item
  ON inventory_unit_conversions(inventory_item_id);

-- Append-only ledger. `quantity_delta_milli` is signed: negative for
-- deductions/waste/spoilage, positive for restorations/receipts.
-- `inventory_item_id` is not a foreign key on purpose: historical movements
-- must survive an item being removed, and AUTOINCREMENT prevents id reuse.
CREATE TABLE IF NOT EXISTS inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_item_id INTEGER NOT NULL,
  inventory_item_name TEXT NOT NULL,
  inventory_item_unit TEXT NOT NULL,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'SALE_DEDUCTION',
    'STOCK_RESTORATION',
    'MANUAL_ADJUSTMENT',
    'PURCHASE_RECEIVED',
    'WASTE',
    'SPOILAGE'
  )),
  quantity_delta_milli INTEGER NOT NULL CHECK (quantity_delta_milli <> 0),
  balance_after_milli INTEGER NOT NULL,
  source_type TEXT,
  source_id TEXT,
  source_line_id INTEGER,
  deduction_key TEXT,
  reverses_movement_id INTEGER REFERENCES inventory_movements(id) ON DELETE RESTRICT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_item_time
  ON inventory_movements(inventory_item_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_source
  ON inventory_movements(source_type, source_id, source_line_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_branch_time
  ON inventory_movements(branch_id, id DESC);

-- Exactly one deduction per order line and ingredient.
CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_deduction_key
  ON inventory_movements(deduction_key, inventory_item_id)
  WHERE movement_type = 'SALE_DEDUCTION' AND deduction_key IS NOT NULL;

-- A deduction can be reversed at most once, by cancellation or manual restore.
CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_reversal
  ON inventory_movements(reverses_movement_id)
  WHERE movement_type = 'STOCK_RESTORATION' AND reverses_movement_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_inventory_movements_no_update
BEFORE UPDATE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'Inventory movements are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_inventory_movements_no_delete
BEFORE DELETE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'Inventory movements cannot be deleted');
END;
