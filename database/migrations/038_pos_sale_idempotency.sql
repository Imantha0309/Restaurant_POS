-- Idempotent POS sale submission.
--
-- Each logical checkout submission carries a client-generated key. The key
-- and a hash of the sale request are stored on the sale so a retry returns the
-- original receipt instead of creating a second paid sale. Existing sales are
-- left untouched with NULL keys; the partial unique index allows that while
-- enforcing uniqueness for every keyed sale. Cloud sync deliberately keeps its
-- existing column list and does not push these local request-control columns.

ALTER TABLE pos_sales ADD COLUMN idempotency_key TEXT;
ALTER TABLE pos_sales ADD COLUMN idempotency_request_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_sales_idempotency_key
  ON pos_sales(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
