-- Versioned progress shared by the web and EPUB app. Existing unversioned data
-- remains intact and is not credited to a replacement file.
CREATE TABLE IF NOT EXISTS book_reading_progress (
  customer_id VARCHAR(255) NOT NULL,
  book_id VARCHAR(50) NOT NULL,
  content_version VARCHAR(48) NOT NULL,
  reading_percentage DOUBLE NOT NULL DEFAULT 0,
  current_page INT NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, book_id, content_version)
) ENGINE=InnoDB;
