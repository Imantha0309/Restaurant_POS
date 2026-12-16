-- Branch sync outbox (Phase 2.4).
-- Records local changes to branch-owned tables so they can be pushed to head office.
-- Never sync: user_sessions, backup_history, printer/terminal/backup-location settings (stored in settings).

CREATE TABLE IF NOT EXISTS sync_outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  row_uid TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sync_outbox_seq ON sync_outbox(seq);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_table_uid ON sync_outbox(table_name, row_uid);

CREATE TABLE IF NOT EXISTS sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  applying INTEGER NOT NULL DEFAULT 0,
  pull_cursor TEXT,
  last_success_at TEXT,
  last_error TEXT,
  last_push_attempt_at TEXT
);

INSERT OR IGNORE INTO sync_state (id, applying) VALUES (1, 0);

-- Connection/config state (token stored via Electron safeStorage; this stores metadata only).
CREATE TABLE IF NOT EXISTS sync_connection (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  server_url TEXT,
  branch_id TEXT,
  branch_code TEXT,
  branch_name TEXT,
  connected_at TEXT,
  updated_at TEXT
);

INSERT OR IGNORE INTO sync_connection (id) VALUES (1);
