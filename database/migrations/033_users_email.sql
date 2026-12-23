-- Optional email per user, used to sign in as an alternative to the username.
-- Unique when set (case-insensitive), empty values are ignored.

ALTER TABLE users ADD COLUMN email TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(lower(email)) WHERE email IS NOT NULL AND email <> '';
