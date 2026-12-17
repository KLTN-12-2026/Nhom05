CREATE TABLE IF NOT EXISTS app_reading_coverage (
  customer_id VARCHAR(255) NOT NULL,
  book_id VARCHAR(50) NOT NULL,
  content_version VARCHAR(48) NOT NULL,
  offset_version INT NOT NULL,
  total_chars INT NOT NULL,
  covered_bits MEDIUMBLOB NOT NULL,
  PRIMARY KEY (customer_id, book_id, content_version, offset_version)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS book_reading_progress (
  customer_id VARCHAR(255) NOT NULL,
  book_id VARCHAR(50) NOT NULL,
  content_version VARCHAR(48) NOT NULL,
  reading_percentage DOUBLE NOT NULL DEFAULT 0,
  current_page INT NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, book_id, content_version)
) ENGINE=InnoDB;
