CREATE TABLE IF NOT EXISTS households (
  household_id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  envelope TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_households_updated_at ON households(updated_at);
