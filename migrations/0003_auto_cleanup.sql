-- Non-destructive migration for automated health checks and cleanup
ALTER TABLE discoveries ADD COLUMN last_checked_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE discoveries ADD COLUMN fail_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_disc_health ON discoveries(status, last_checked_at ASC);
