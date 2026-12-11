-- Chạy trước khi triển khai Backend mới. Chỉ tạo bảng riêng của APP.
CREATE TABLE IF NOT EXISTS app_reading_coverage (
  customer_id VARCHAR(255) NOT NULL,
  book_id VARCHAR(50) NOT NULL,
  content_version VARCHAR(48) NOT NULL,
  offset_version INT NOT NULL,
  total_chars INT NOT NULL,
  covered_bits MEDIUMBLOB NOT NULL,
  PRIMARY KEY (customer_id, book_id, content_version, offset_version)
) ENGINE=InnoDB;
-- Rollback sau khi dừng phiên bản Backend dùng bảng này:
-- RENAME TABLE app_reading_coverage TO app_reading_coverage_20261209_backup;
-- Khôi phục từ bản sao trước khi triển khai lại, tránh mất tiến độ đã xác nhận.
