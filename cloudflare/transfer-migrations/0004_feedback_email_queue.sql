-- Ghi hàng đợi cùng giao dịch tạo báo cáo để không mất email khi dịch vụ gửi gián đoạn.
CREATE TABLE IF NOT EXISTS feedback_mail_queue (
  report_id TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS feedback_mail_due ON feedback_mail_queue(sent_at, next_attempt_at, lease_until);
CREATE INDEX IF NOT EXISTS feedback_reports_owner_page ON feedback_reports(user_id, created_at DESC, id DESC);
CREATE TRIGGER IF NOT EXISTS feedback_enqueue_email AFTER INSERT ON feedback_reports
BEGIN
  INSERT OR IGNORE INTO feedback_mail_queue (report_id) VALUES (NEW.id);
END;
