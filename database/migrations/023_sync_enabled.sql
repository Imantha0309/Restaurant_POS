-- Head Office Sync enabled/disabled flag (Phase 2).
-- `enabled` = 1 means the user has switched sync ON for this branch.
-- `failed_count` tracks consecutive failed push attempts for the UI warning.

ALTER TABLE sync_connection ADD COLUMN enabled INTEGER NOT NULL DEFAULT 0;

ALTER TABLE sync_state ADD COLUMN failed_count INTEGER NOT NULL DEFAULT 0;
