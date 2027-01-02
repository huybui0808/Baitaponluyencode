-- VI: Chỉ rút hạn các mã chắc chắn dùng thời hạn 24 giờ.
-- EN: Existing rows have no creation time. Preserve ambiguous 12-hour rows.
-- Allow for small clock differences between the Worker and D1.
UPDATE file_transfers SET expires_at = expires_at - 43200, lease = NULL
WHERE expires_at > unixepoch() + 43200 + 300;
DELETE FROM file_transfers WHERE expires_at <= unixepoch();
DROP TRIGGER IF EXISTS remove_transfer_after_three_opens;
DROP TABLE IF EXISTS file_transfer_opens;
