-- =============================================================================
-- HỆ THỐNG QUẢN LÝ & ĐỌC SÁCH TRỰC TUYẾN - HALMBOOK
-- DATABASE SCHEMA HOÀN CHỈNH (ĐÃ ĐỒNG BỘ TOÀN DIỆN VỚI BACKEND & FRONTEND)
-- =============================================================================

-- Chọn database trống trước khi chạy. Với hệ thống hiện có, dùng các migration bổ sung.
-- Không xóa bảng, không tắt kiểm tra khóa ngoại và không chuyển sang database khác.

-- =============================================================================
-- 1. CÁC BẢNG ĐỘC LẬP / CẤU HÌNH BAN ĐẦU
-- =============================================================================

-- 1.1 Bảng Thể loại sách (Category)
CREATE TABLE IF NOT EXISTS category (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(255) NOT NULL
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 1.2 Bảng Hạng thành viên độc giả (Membership Tier) - Đồng bộ HangTv.jsx
CREATE TABLE IF NOT EXISTS membership_tier (
    tier_id INT AUTO_INCREMENT PRIMARY KEY,
    rank_order INT NULL,
    upgrade_reward INT NULL,
    benefits_json TEXT NULL,
    tier_name VARCHAR(100) NOT NULL,               -- 'Thợ Cày', 'Cao Thủ Cày', 'Lão Nông', 'Đại Điền Chủ'
    min_books_required INT DEFAULT 0,              -- 0, 10, 50, 150 cuốn
    min_potato_required INT DEFAULT 0,             -- Số khoai tích lũy yêu cầu
    discount_percent INT DEFAULT 0,                -- Giảm 0%, 5%, 10%, 20% phí thuê trọn đời
    badge_icon VARCHAR(100),                       -- Icon giao diện (ph-shield, ph-medal...)
    description VARCHAR(255)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 1.3 Bảng Gói nạp Khoai Tây (Potato Package) - Đồng bộ QLUuDaiVsGoi.jsx & ThanhToan.jsx
CREATE TABLE IF NOT EXISTS potato_package (
    package_id INT AUTO_INCREMENT PRIMARY KEY,
    package_name VARCHAR(255) NOT NULL,            -- 'Gói Khởi Động 🥔', 'Gói VIP Tháng 🥔'
    potato_amount INT NOT NULL,                    -- Số khoai gốc (100, 500, 1200)
    bonus_potato INT DEFAULT 0,                    -- Khoai thưởng kèm
    price_vnd DOUBLE NOT NULL,                     -- Giá bán bằng VND
    badge_tag VARCHAR(50),                         -- 'Bán chạy nhất', 'Ưu đãi HOT'
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 1.4 Bảng Sách điện tử (Book)
CREATE TABLE IF NOT EXISTS book (
    book_id VARCHAR(50) PRIMARY KEY,
    book_name VARCHAR(255) NOT NULL,
    isbn VARCHAR(50) NULL,
    author VARCHAR(255) NOT NULL,
    publisher VARCHAR(255),
    year_of_publication INT,
    year_of_published INT,
    table_of_contents LONGTEXT,
    total_pages INT DEFAULT 0,
    rent_price DOUBLE NOT NULL DEFAULT 0.0,
    read_count INT DEFAULT 0,
    img_url VARCHAR(500) NOT NULL,                 -- URL ảnh bìa Cloudinary
    img_public_id VARCHAR(255) NULL,
    pdf_url VARCHAR(500) NOT NULL,                 -- URL file PDF đọc sách Cloudinary
    pdf_public_id VARCHAR(255) NULL,
    audio_url VARCHAR(500) NULL,                   -- URL Audio preview trích đọc
    file_format VARCHAR(20) DEFAULT 'PDF',
    file_size_mb DOUBLE DEFAULT 0.0,
    description TEXT,
    status VARCHAR(30) DEFAULT 'PUBLISHED',        -- 'PUBLISHED', 'DRAFT', 'HIDDEN'
    category_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_book_category FOREIGN KEY (category_id) REFERENCES category(category_id) ON DELETE SET NULL
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 1.5 Bảng Mã khuyến mãi / Giảm giá (Promotion)
CREATE TABLE IF NOT EXISTS promotion (
    promotion_id VARCHAR(50) PRIMARY KEY,
    promotion_name VARCHAR(255) NOT NULL,
    description TEXT,
    discount_percent INT DEFAULT 0,
    discount_amount INT DEFAULT 0,
    start_date DATETIME,
    end_date DATETIME,
    status VARCHAR(50) DEFAULT 'ACTIVE',
    category_id INT NULL,
    book_id VARCHAR(50) NULL,
    CONSTRAINT fk_promotion_category FOREIGN KEY (category_id) REFERENCES category(category_id) ON DELETE SET NULL,
    CONSTRAINT fk_promotion_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- =============================================================================
-- 2. TÀI KHOẢN, KHÁCH HÀNG & PHÂN HỆ NGƯỜI DÙNG
-- =============================================================================

-- 2.1 Bảng Tài khoản đăng nhập (Account)
CREATE TABLE IF NOT EXISTS account (
    account_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'ROLE_USER', -- 'ROLE_USER', 'ROLE_ADMIN'
    provider VARCHAR(50) DEFAULT 'HALMBook',       -- 'HALMBook', 'GOOGLE', 'FACEBOOK'
    otp_code VARCHAR(10) NULL,
    otp_expiration DATETIME NULL,
    status VARCHAR(20) DEFAULT 'ACTIVE'            -- 'ACTIVE', 'LOCKED', 'BANNED'
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 2.2 Bảng Khách hàng / Độc giả (Customer)
CREATE TABLE IF NOT EXISTS customer (
    customer_id VARCHAR(255) PRIMARY KEY,           -- Mã định dạng: id#C00001
    customer_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    phone_number VARCHAR(20),
    address VARCHAR(255),
    avatar TEXT,
    avatar_url VARCHAR(500) DEFAULT 'https://api.dicebear.com/7.x/bottts/svg?seed=HalmBook',
    gender BIT(1) DEFAULT 0,
    birthday DATETIME,
    potato_balance INT DEFAULT 0,                  -- Số dư Khoai Tây hiện tại
    total_potato_earned INT DEFAULT 0,             -- Tổng khoai tích lũy xét cấp
    streak_days INT DEFAULT 0,                     -- Chuỗi ngày đọc sách liên tục
    last_streak_date DATE NULL,                    -- Ngày ghi nhận streak gần nhất
    tier_id INT NULL DEFAULT 1,                    -- Hạng thành viên liên kết
    account_id INT UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_customer_account FOREIGN KEY (account_id) REFERENCES account(account_id) ON DELETE CASCADE,
    CONSTRAINT fk_customer_tier FOREIGN KEY (tier_id) REFERENCES membership_tier(tier_id) ON DELETE SET NULL
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 2.3 Bảng Lịch sử biến động Khoai Tây (Potato Transaction)
CREATE TABLE IF NOT EXISTS potato_transaction (
    trans_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    amount INT NOT NULL,                           -- Số khoai (+10, -9, +500...)
    balance_after INT NOT NULL,                    -- Số dư sau giao dịch
    type VARCHAR(50) NOT NULL,                     -- 'TOPUP', 'RENT_BOOK', 'RENEW_BOOK', 'REWARD'
    description VARCHAR(255),                      -- 'Thuê sách: Ngày Xưa Có Một Chuyện Tình (7 ngày)'
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_potato_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 2.4 Bảng Trích dẫn & Bookmark trang sách (Reading Note & Bookmark)
CREATE TABLE IF NOT EXISTS reading_note_bookmark (
    note_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    page_number INT NOT NULL,
    highlight_text TEXT,                           -- Đoạn văn trích dẫn lưu lại
    personal_note TEXT,                            -- Ghi chú của độc giả / AI Summary
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_note_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE,
    CONSTRAINT fk_note_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- =============================================================================
-- 3. GIỎ HÀNG, ĐƠN HÀNG & QUYỀN ĐỌC SÁCH
-- =============================================================================

-- 3.1 Bảng Giỏ hàng (Cart)
CREATE TABLE IF NOT EXISTS cart (
    coupon_code VARCHAR(100) NULL,
    cart_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL UNIQUE,
    CONSTRAINT fk_cart_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3.2 Bảng Chi tiết Giỏ hàng (Cart Item)
CREATE TABLE IF NOT EXISTS cart_item (
    offer_id VARCHAR(64) NULL,
    cart_item_id INT AUTO_INCREMENT PRIMARY KEY,
    cart_id INT NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    plan_key VARCHAR(50) NULL,                     -- '1', '3', '7', 'forever'
    rental_days INT DEFAULT 7,                     -- Số ngày thuê
    created_at DATETIME(6) DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    selected_price DOUBLE DEFAULT 0.0,             -- Đơn giá tương ứng với gói
    CONSTRAINT fk_cartitem_cart FOREIGN KEY (cart_id) REFERENCES cart(cart_id) ON DELETE CASCADE,
    CONSTRAINT fk_cartitem_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3.3 Bảng Đơn hàng (Orders)
CREATE TABLE IF NOT EXISTS orders (
    INDEX idx_orders_customer_status (customer_id, payment_status, order_date),
    checkout_offer_discount DOUBLE NULL,
    orders_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    total_amount DOUBLE NOT NULL,
    discount_amount DOUBLE DEFAULT 0.0,
    payment_currency VARCHAR(10) DEFAULT 'VND',    -- 'VND' hoặc 'POTATO'
    order_type VARCHAR(30) DEFAULT 'RENT_BOOK',    -- 'RENT_BOOK', 'TOPUP_POTATO', 'BUY_BOOK'
    payment_status VARCHAR(50) DEFAULT 'PENDING',  -- 'PENDING', 'SUCCESS', 'FAILED'
    payment_method VARCHAR(50) DEFAULT 'VNPAY',    -- 'VNPAY', 'POTATO_WALLET'
    transaction_no VARCHAR(100) UNIQUE,            -- Mã giao dịch / khóa idempotency toàn cục
    checkout_subtotal DOUBLE NULL,
    checkout_tier_discount DOUBLE NULL,
    checkout_coupon_discount DOUBLE NULL,
    checkout_policy_revision BIGINT NULL,
    checkout_fingerprint VARCHAR(64) NULL,
    topup_package_id INT NULL,
    topup_package_name VARCHAR(255) NULL,
    topup_potato_amount INT NULL,
    promotion_id VARCHAR(50) NULL,
    order_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE RESTRICT,
    CONSTRAINT fk_orders_promotion FOREIGN KEY (promotion_id) REFERENCES promotion(promotion_id) ON DELETE SET NULL
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS momo_topup_order (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id VARCHAR(50) NOT NULL,
    request_id VARCHAR(50) NOT NULL,
    customer_id VARCHAR(255) NOT NULL,
    package_id INT NOT NULL,
    package_name VARCHAR(120) NOT NULL,
    amount_vnd BIGINT NOT NULL,
    potato_amount INT NOT NULL,
    status ENUM('PENDING','PAID','FAILED') NOT NULL,
    gateway_transaction_id VARCHAR(80) NULL UNIQUE,
    created_at DATETIME(6) NOT NULL,
    paid_at DATETIME(6) NULL,
    CONSTRAINT uk_momo_topup_order_id UNIQUE (order_id),
    CONSTRAINT uk_momo_topup_request_id UNIQUE (request_id),
    INDEX idx_momo_topup_customer (customer_id),
    CONSTRAINT fk_momo_topup_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3.4 Bảng Chi tiết Đơn hàng (Order Item)
CREATE TABLE IF NOT EXISTS order_item (
    offer_id VARCHAR(64) NULL,
    order_item_id INT AUTO_INCREMENT PRIMARY KEY,
    orders_id INT NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    price DOUBLE NOT NULL DEFAULT 0.0,
    duration_days INT DEFAULT 30,                  -- Thời hạn thuê
    rental_type VARCHAR(20) DEFAULT 'RENT',        -- 'RENT' hoặc 'BUY'
    CONSTRAINT fk_orderitem_orders FOREIGN KEY (orders_id) REFERENCES orders(orders_id) ON DELETE CASCADE,
    CONSTRAINT fk_orderitem_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE RESTRICT
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3.5 Bảng Tủ sách cá nhân & Hồ sơ quyền truy cập đọc trực tuyến (Access Record)
CREATE TABLE IF NOT EXISTS access_record (
    INDEX idx_access_status_end (status, end_date),
    INDEX idx_access_customer_book (customer_id, book_id),
    access_record_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    start_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    end_date DATETIME NOT NULL,                    -- Ngày hết hạn đọc sách
    status VARCHAR(50) DEFAULT 'ACTIVE',           -- 'ACTIVE', 'EXPIRED'
    current_page INT DEFAULT 1,                    -- Trang đang đọc dở
    reading_percentage DOUBLE DEFAULT 0.0,         -- Tiến độ % đọc hoàn thành
    last_read_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    renew_count INT DEFAULT 0,                     -- Số lần gia hạn thêm thời gian
    CONSTRAINT fk_access_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE,
    CONSTRAINT fk_access_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- =============================================================================
-- 4. TƯƠNG TÁC ĐỘC GIẢ & TRỢ LÝ AI CHATBOT
-- =============================================================================

-- 4.1 Bảng Đánh giá & Bình luận sách (Evaluate)
CREATE TABLE IF NOT EXISTS evaluate (
    INDEX idx_eval_book_created (book_id, created_at),
    evaluate_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    star INT NOT NULL DEFAULT 5,                   -- Số sao đánh giá (1 -> 5)
    content TEXT,
    likes_count INT DEFAULT 0,                     -- Lượt thích bình luận
    parent_id INT NULL,                            -- ID bình luận cha (hỗ trợ reply phân cấp)
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_evaluate_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE,
    CONSTRAINT fk_evaluate_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE CASCADE,
    CONSTRAINT fk_evaluate_parent FOREIGN KEY (parent_id) REFERENCES evaluate(evaluate_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4.2 Bảng Phiên hội thoại Chatbot (Chat Session)
CREATE TABLE IF NOT EXISTS chat_session (
    chat_session_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    start_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_interaction DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_chatsession_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4.3 Bảng Tin nhắn Chatbot (Chat Message)
CREATE TABLE IF NOT EXISTS chat_message (
    chat_message_id INT AUTO_INCREMENT PRIMARY KEY,
    chat_session_id INT NOT NULL,
    sender VARCHAR(50) NOT NULL,                   -- 'USER', 'BOT', 'SYSTEM'
    content TEXT NOT NULL,
    sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_chatmessage_session FOREIGN KEY (chat_session_id) REFERENCES chat_session(chat_session_id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4.4 Bảng Phiếu Hỗ Trợ & Khiếu Nại (Support Ticket) - Đồng bộ SupportTicket.java & UserSupportController
CREATE TABLE IF NOT EXISTS support_ticket (
    INDEX idx_ticket_status_created (status, created_at),
    ticket_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    ticket_code VARCHAR(50) NOT NULL UNIQUE,
    customer_id VARCHAR(255) NULL,
    sender_name VARCHAR(150),
    sender_email VARCHAR(150),
    sender_phone VARCHAR(50),
    category VARCHAR(50) DEFAULT 'OTHER',          -- 'PAYMENT', 'READING', 'ACCOUNT', 'COPYRIGHT', 'OTHER'
    priority VARCHAR(20) DEFAULT 'NORMAL',         -- 'LOW', 'NORMAL', 'HIGH', 'URGENT'
    subject VARCHAR(255),
    message TEXT,
    status VARCHAR(30) DEFAULT 'pending',          -- 'pending', 'in_progress', 'resolved', 'closed'
    admin_reply TEXT,
    chat_history LONGTEXT,
    reply_at DATETIME NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_ticket_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE SET NULL
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4.5 Bảng Thông Báo Hệ Thống (Notification) - Đồng bộ Notification.java & ThongBao.jsx
CREATE TABLE IF NOT EXISTS notification (
    INDEX idx_notif_customer_unread (customer_id, is_read),
    notification_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    broadcast_id VARCHAR(36) NULL,
    title VARCHAR(255),
    message TEXT,
    type VARCHAR(50) DEFAULT 'SYSTEM',             -- 'TOPUP', 'RENT', 'EXPIRING', 'REWARD', 'SYSTEM'
    link VARCHAR(255) NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_notification_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE,
    UNIQUE KEY uk_notification_broadcast_customer (broadcast_id, customer_id)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4.6 Bảng Sách Yêu Thích (Favorite Book / Wishlist) - Đồng bộ FavoriteBook.java
CREATE TABLE IF NOT EXISTS favorite_book (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    book_id VARCHAR(50) NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_fav_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE,
    CONSTRAINT fk_fav_book FOREIGN KEY (book_id) REFERENCES book(book_id) ON DELETE CASCADE,
    UNIQUE KEY uk_fav_customer_book (customer_id, book_id)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4.7 Bảng Nhận Thưởng Nhiệm Vụ Độc Giả (User Mission Claim) - Đồng bộ UserMissionClaim.java & NhiemVu.jsx
CREATE TABLE IF NOT EXISTS user_mission_claim (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    mission_id VARCHAR(100) NOT NULL,
    claim_date DATE NOT NULL,
    reward_potato INT DEFAULT 5,
    claim_key VARCHAR(64) NULL,
    reward_xp INT NULL,
    mission_title VARCHAR(150) NULL,
    mission_period VARCHAR(20) NULL,
    balance_after INT NULL,
    UNIQUE KEY uk_mission_claim_key (claim_key),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_mission_customer FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON DELETE CASCADE,
    KEY idx_mission_claim (customer_id, mission_id, claim_date)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Banner channels: existing website banners default to WEB.
-- Run against the application's MySQL database before deploying platform-aware banners.
-- Existing records remain WEB. This script can be run repeatedly without deleting banners.
CREATE TABLE IF NOT EXISTS banners (
    banner_id VARCHAR(64) NOT NULL PRIMARY KEY,
    platform VARCHAR(8) NOT NULL DEFAULT 'WEB',
    layout_type VARCHAR(50),
    eyebrow VARCHAR(255),
    title VARCHAR(255),
    title_highlight VARCHAR(255),
    description LONGTEXT,
    action_text VARCHAR(100),
    action_link TEXT,
    icon VARCHAR(100),
    gradient TEXT,
    image_url LONGTEXT,
    image_mode VARCHAR(50),
    is_active BIT DEFAULT 1,
    order_index INT DEFAULT 0,
    extra_data_json LONGTEXT,
    created_at DATETIME(6),
    updated_at DATETIME(6),
    INDEX idx_banners_platform_active_order (platform, is_active, order_index)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Apply to the existing application database before deploying broadcast notifications.
-- Existing notifications remain unchanged. Re-running this migration is safe.
CREATE TABLE IF NOT EXISTS notification_broadcast (
    request_id VARCHAR(36) NOT NULL PRIMARY KEY,
    admin_username VARCHAR(255) NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    title VARCHAR(150) NOT NULL,
    message TEXT NOT NULL,
    target VARCHAR(16) NOT NULL,
    link VARCHAR(255) NOT NULL,
    sent_count INT NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Missions shared by App / Web and managed from Admin.
CREATE TABLE IF NOT EXISTS mission (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    description VARCHAR(500) NOT NULL,
    condition_type VARCHAR(40) NOT NULL,
    period VARCHAR(20) NOT NULL,
    target_value INT NOT NULL,
    reward_potato INT NOT NULL,
    reward_xp INT NOT NULL,
    active BIT(1) NOT NULL DEFAULT b'1',
    order_index INT NOT NULL DEFAULT 0
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mission_activity (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    customer_id VARCHAR(255) NOT NULL,
    activity_date DATE,
    kind VARCHAR(40),
    progress_value INT NOT NULL DEFAULT 0,
    last_event_at TIMESTAMP(6) NULL,
    session_id VARCHAR(64),
    book_id VARCHAR(255)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Shared membership and rental pricing configuration.
CREATE TABLE IF NOT EXISTS commerce_policy (
    id INT NOT NULL PRIMARY KEY,
    revision BIGINT NOT NULL,
    rental_plans_json TEXT NOT NULL,
    updated_at DATETIME(6)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Admin-managed book offers.
CREATE TABLE IF NOT EXISTS book_offer (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    version BIGINT NOT NULL DEFAULT 0,
    kind VARCHAR(16) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description VARCHAR(500),
    image_url VARCHAR(2048),
    plan_key VARCHAR(16) NOT NULL,
    price_khoai INT NOT NULL,
    status VARCHAR(16) NOT NULL,
    start_date DATETIME(6),
    end_date DATETIME(6),
    order_index INT NOT NULL DEFAULT 0
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS book_offer_book (
    offer_id VARCHAR(64) NOT NULL,
    position_index INT NOT NULL,
    book_id VARCHAR(255) NOT NULL,
    PRIMARY KEY (offer_id, position_index),
    UNIQUE KEY uk_offer_book (offer_id, book_id),
    CONSTRAINT fk_offer_book_offer FOREIGN KEY (offer_id) REFERENCES book_offer(id) ON DELETE CASCADE
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Add missing tables only. Select the application database first.
-- Existing rows, including redeemed vouchers and uploaded music, stay untouched.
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
