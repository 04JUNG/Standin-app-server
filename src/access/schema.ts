export const ACCESS_SCHEMA = `
CREATE TABLE IF NOT EXISTS supporter_access_codes (
  id UUID PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  installation_id TEXT REFERENCES installations(id) ON DELETE CASCADE,
  redeemed_at TIMESTAMPTZ,
  CHECK ((installation_id IS NULL) = (redeemed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS supporter_access_installation ON supporter_access_codes(installation_id);
CREATE TABLE IF NOT EXISTS supporter_access_attempts (
  installation_id TEXT PRIMARY KEY REFERENCES installations(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL
);
ALTER TABLE supporter_access_codes ADD COLUMN IF NOT EXISTS managed BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS supporter_access_active_device
 ON supporter_access_codes(installation_id) WHERE revoked_at IS NULL AND installation_id IS NOT NULL;

-- One row per call (also the idempotency key). Money never uses floating-point storage.
CREATE TABLE IF NOT EXISTS access_calls (
  id UUID PRIMARY KEY,
  code_id UUID REFERENCES supporter_access_codes(id) ON DELETE CASCADE,
  installation_id TEXT REFERENCES installations(id) ON DELETE SET NULL,
  period TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  held BIGINT NOT NULL CHECK(held >= 0),
  cost BIGINT NOT NULL DEFAULT 0 CHECK(cost >= 0),
  charged BIGINT NOT NULL DEFAULT 0 CHECK(charged >= 0 AND charged <= cost),
  input_tokens INTEGER,
  cached_tokens INTEGER,
  output_tokens INTEGER
);
CREATE INDEX IF NOT EXISTS access_calls_period ON access_calls(code_id,period);
CREATE INDEX IF NOT EXISTS access_calls_pending ON access_calls(code_id) WHERE finished_at IS NULL;
CREATE TABLE IF NOT EXISTS access_changes (
  id UUID PRIMARY KEY,
  code_id UUID NOT NULL REFERENCES supporter_access_codes(id) ON DELETE CASCADE,
  installation_id TEXT REFERENCES installations(id) ON DELETE SET NULL,
  period TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  action TEXT NOT NULL,
  delta BIGINT NOT NULL DEFAULT 0,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS access_changes_period ON access_changes(code_id,period);
`;
