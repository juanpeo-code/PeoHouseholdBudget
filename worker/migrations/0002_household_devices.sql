CREATE TABLE IF NOT EXISTS household_devices (
  household_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  PRIMARY KEY (household_id, device_id),
  FOREIGN KEY (household_id) REFERENCES households(household_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_household_devices_token
  ON household_devices(household_id, token_hash, status);
