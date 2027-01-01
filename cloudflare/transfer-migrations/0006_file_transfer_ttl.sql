-- Chuyển hạn của các mã hiện có từ 24 giờ xuống 12 giờ.
UPDATE file_transfers SET expires_at = expires_at - 43200, lease = NULL;
DELETE FROM file_transfers WHERE expires_at <= unixepoch();
DROP TRIGGER IF EXISTS remove_transfer_after_three_opens;
DROP TABLE IF EXISTS file_transfer_opens;
