-- Select the application database first. Add missing fields without replacing existing ones.
SET @halm_sql = IF(EXISTS(SELECT 1 FROM information_schema.columns
  WHERE table_schema=DATABASE() AND table_name='book' AND column_name='table_of_contents'),
  'SELECT 1', 'ALTER TABLE book ADD COLUMN table_of_contents LONGTEXT NULL');
PREPARE halm_stmt FROM @halm_sql;
EXECUTE halm_stmt;
DEALLOCATE PREPARE halm_stmt;

SET @halm_new_year = NOT EXISTS(SELECT 1 FROM information_schema.columns
  WHERE table_schema=DATABASE() AND table_name='book' AND column_name='year_of_published');
SET @halm_sql = IF(@halm_new_year, 'ALTER TABLE book ADD COLUMN year_of_published INT NULL', 'SELECT 1');
PREPARE halm_stmt FROM @halm_sql;
EXECUTE halm_stmt;
DEALLOCATE PREPARE halm_stmt;

-- Only populate the newly added column on old installations. Preserve the original column.
SET @halm_sql = IF(@halm_new_year AND EXISTS(SELECT 1 FROM information_schema.columns
  WHERE table_schema=DATABASE() AND table_name='book' AND column_name='year_of_publication'),
  'UPDATE book SET year_of_published=year_of_publication, updated_at=updated_at WHERE year_of_published IS NULL AND year_of_publication IS NOT NULL', 'SELECT 1');
PREPARE halm_stmt FROM @halm_sql;
EXECUTE halm_stmt;
DEALLOCATE PREPARE halm_stmt;

CREATE TABLE IF NOT EXISTS book_gift (
    gift_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    sender_customer_id VARCHAR(255) NOT NULL,
    receiver_customer_id VARCHAR(255) NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    plan_key VARCHAR(50),
    rental_days INT,
    potato_price INT NOT NULL,
    message TEXT,
    created_at DATETIME(6),
    CONSTRAINT fk_gift_sender FOREIGN KEY (sender_customer_id) REFERENCES customer(customer_id),
    CONSTRAINT fk_gift_receiver FOREIGN KEY (receiver_customer_id) REFERENCES customer(customer_id),
    CONSTRAINT fk_gift_book FOREIGN KEY (book_id) REFERENCES book(book_id)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_music (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    title VARCHAR(255) NOT NULL,
    original_filename VARCHAR(255),
    file_url VARCHAR(500) NOT NULL,
    file_size BIGINT,
    created_at DATETIME(6),
    CONSTRAINT fk_music_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_voucher (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    promotion_id VARCHAR(50),
    code VARCHAR(100) NOT NULL,
    title VARCHAR(255),
    description TEXT,
    discount_percent INT DEFAULT 0,
    discount_amount INT DEFAULT 0,
    min_order_value INT DEFAULT 0,
    is_used BIT DEFAULT 0,
    used_at DATETIME(6),
    saved_at DATETIME(6),
    start_date DATETIME(6),
    end_date DATETIME(6),
    is_exclusive BIT DEFAULT 0,
    exclusive_note VARCHAR(255),
    CONSTRAINT fk_voucher_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id),
    CONSTRAINT fk_voucher_promotion FOREIGN KEY (promotion_id) REFERENCES promotion(promotion_id)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_settings (
    setting_key VARCHAR(64) PRIMARY KEY,
    setting_value TEXT,
    description VARCHAR(255),
    updated_at DATETIME(6)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
