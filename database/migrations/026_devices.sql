-- Access model: POS device registration (Users and Access, "Registering a device").
-- A manager creates a one-time pairing code; the device redeems it and becomes
-- active. Revoked devices stay in the table so history is kept.

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  pairing_code_hash TEXT,
  pairing_code_salt TEXT,
  pairing_expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  paired_at TEXT,
  last_seen_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
