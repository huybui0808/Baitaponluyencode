ALTER TABLE feedback_reports ADD COLUMN user_id TEXT;
ALTER TABLE feedback_reports ADD COLUMN user_email TEXT;
ALTER TABLE feedback_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'new'
  CHECK (status IN ('new', 'reviewing', 'resolved', 'archived'));
ALTER TABLE feedback_reports ADD COLUMN admin_note TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback_reports ADD COLUMN reviewed_at INTEGER;
ALTER TABLE feedback_reports ADD COLUMN reviewed_by TEXT;
CREATE INDEX IF NOT EXISTS feedback_reports_status_created ON feedback_reports(status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS feedback_reports_user ON feedback_reports(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_reports_email ON feedback_reports(user_email COLLATE NOCASE, created_at DESC);
