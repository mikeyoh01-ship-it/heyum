-- Add idempotency_key column to consult_message for follow-up deduplication (Spec §7.1)
ALTER TABLE consult_message
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) UNIQUE;
