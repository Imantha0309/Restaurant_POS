-- Menu model: kitchen station, tax group and recipe (ingredients) per item.
-- A recipe links a menu item to stock items, so sending an order can deduct
-- stock later. Quantities are decimal (for example 0.25 kg of cheese).

ALTER TABLE products ADD COLUMN station TEXT NOT NULL DEFAULT 'kitchen';
ALTER TABLE products ADD COLUMN tax_group TEXT NOT NULL DEFAULT 'standard';

CREATE TABLE IF NOT EXISTS product_recipes (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity REAL NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (product_id, inventory_item_id)
);

CREATE INDEX IF NOT EXISTS idx_product_recipes_item ON product_recipes(inventory_item_id);
