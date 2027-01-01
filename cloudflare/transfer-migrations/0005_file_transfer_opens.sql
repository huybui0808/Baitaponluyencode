-- Mỗi lượt mở có một biên nhận để thử lại an toàn khi mất phản hồi.
CREATE TABLE IF NOT EXISTS file_transfer_opens (
  transfer_id TEXT NOT NULL,
  lease TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (transfer_id, lease)
);
CREATE INDEX IF NOT EXISTS file_transfer_opens_expiry ON file_transfer_opens(expires_at);
CREATE TRIGGER IF NOT EXISTS remove_transfer_after_three_opens
AFTER INSERT ON file_transfer_opens
WHEN (SELECT COUNT(*) FROM file_transfer_opens WHERE transfer_id = NEW.transfer_id) >= 3
BEGIN
  DELETE FROM file_transfers WHERE id = NEW.transfer_id;
END;
