CREATE TABLE IF NOT EXISTS household_invites (
  invite_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY (household_id) REFERENCES households(household_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_household_invites_expiry
  ON household_invites(household_id, expires_at, accepted_at);
