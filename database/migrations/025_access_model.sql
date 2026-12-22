-- Access model: PIN sign-in for POS staff (Users and Access).
-- A PIN is hashed with the same scrypt settings as a password; the plain PIN
-- is never stored. must_change_pin forces a new PIN after a temporary one.

ALTER TABLE users ADD COLUMN pin_hash TEXT;
ALTER TABLE users ADD COLUMN pin_salt TEXT;
ALTER TABLE users ADD COLUMN pin_updated_at TEXT;
ALTER TABLE users ADD COLUMN must_change_pin INTEGER NOT NULL DEFAULT 0;
