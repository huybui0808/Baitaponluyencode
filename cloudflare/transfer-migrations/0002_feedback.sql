CREATE TABLE IF NOT EXISTS feedback_reports (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  steps TEXT NOT NULL,
  expected TEXT NOT NULL,
  context TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_reports_created ON feedback_reports(created_at);
CREATE TABLE IF NOT EXISTS feedback_budgets (
  bucket INTEGER PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL
);
