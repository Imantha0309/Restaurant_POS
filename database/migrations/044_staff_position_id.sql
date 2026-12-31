-- Add position_id to users so staff accounts can reference a job position.
-- Additive migration only: no existing column is renamed, dropped or modified.

ALTER TABLE users ADD COLUMN position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_position_id ON users(position_id);

-- Backfill: no-op on fresh installs since the column starts NULL.
