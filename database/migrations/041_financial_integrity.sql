-- Financial integrity improvements.
--
-- Adds a separate refund payout method column so the original transaction's
-- payment method (already stored in `payment_method`) is preserved while the
-- actual cash/card/etc. payout method is recorded independently. No existing
-- column is renamed or multiplied: migration 011 already converted all money
-- columns to integer cents.

ALTER TABLE refunds ADD COLUMN refund_payment_method TEXT;

CREATE INDEX IF NOT EXISTS idx_refunds_refund_payment_method ON refunds(refund_payment_method);
