CREATE TABLE IF NOT EXISTS file_transfers (
  id TEXT PRIMARY KEY NOT NULL,
  payload BLOB NOT NULL,
  expires_at INTEGER NOT NULL,
  lease TEXT
);
CREATE INDEX IF NOT EXISTS file_transfers_expiry ON file_transfers(expires_at);
CREATE TABLE IF NOT EXISTS transfer_budgets (
  bucket TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS transfer_budgets_updated ON transfer_budgets(updated_at);
