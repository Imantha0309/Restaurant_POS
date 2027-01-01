-- Scheduled PDF report notifications (WhatsApp via OpenWA/Meta, email fallback).

CREATE TABLE IF NOT EXISTS notification_jobs (
  id BIGSERIAL PRIMARY KEY,
  report_type TEXT NOT NULL CHECK (report_type IN ('daily', 'monthly', 'yearly', 'test')),
  branch_id TEXT NOT NULL DEFAULT '',
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_jobs_period
  ON notification_jobs (report_type, branch_id, period_start, period_end)
  WHERE report_type <> 'test';

CREATE INDEX IF NOT EXISTS idx_notification_jobs_due
  ON notification_jobs (status, next_attempt_at);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id BIGSERIAL PRIMARY KEY,
  job_id BIGINT NOT NULL REFERENCES notification_jobs(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  provider TEXT NOT NULL,
  recipient_masked TEXT NOT NULL,
  recipient_hash TEXT NOT NULL,
  idempotency_key TEXT,
  provider_message_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('accepted', 'delivered', 'read', 'failed')),
  error_code TEXT,
  error_message TEXT,
  attempt INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_job ON notification_deliveries (job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_key ON notification_deliveries (idempotency_key);

CREATE TABLE IF NOT EXISTS notification_health (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
  session_state TEXT,
  latency_ms INTEGER,
  error_message TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_health_provider ON notification_health (provider, checked_at DESC);

CREATE TABLE IF NOT EXISTS notification_webhook_events (
  event_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT,
  payload JSONB,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner notification contact and schedule defaults. Defaults stay on the dedicated test number.
INSERT INTO head_office_settings (key, value_json) VALUES
  ('notify.ownerWhatsApp', '"+94717141515"'::jsonb),
  ('notify.ownerEmail', '""'::jsonb),
  ('notify.dailyEnabled', 'true'::jsonb),
  ('notify.monthlyEnabled', 'true'::jsonb),
  ('notify.yearlyEnabled', 'true'::jsonb),
  ('notify.dailyHour', '7'::jsonb),
  ('notify.monthlyDay', '1'::jsonb),
  ('notify.monthlyHour', '7'::jsonb),
  ('notify.yearlyHour', '7'::jsonb)
ON CONFLICT (key) DO NOTHING;
