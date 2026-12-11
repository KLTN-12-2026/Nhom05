package com.example.demochatbot.controller;

import com.example.demochatbot.dto.BookBasicDto;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.dto.BookDto;
import com.example.demochatbot.dto.AddToCartRequest;
import com.example.demochatbot.dto.CartItemDto;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.book.BookService;
import com.example.demochatbot.service.cart.CartService;
import com.example.demochatbot.service.evaluate.EvaluateService;
import com.example.demochatbot.service.order.OrderService;
import com.example.demochatbot.service.bookmark.BookmarkService;
import com.example.demochatbot.service.tier.TierService;
import com.example.demochatbot.dto.ReadingNoteBookmarkDto;
import com.example.demochatbot.dto.ReadingNoteBookmarkRequest;
import com.example.demochatbot.dto.EvaluateDto;
import com.example.demochatbot.dto.EvaluateCreateRequest;
import com.example.demochatbot.dto.ChangePasswordRequest;
import com.example.demochatbot.dto.CheckoutRequest;
import com.example.demochatbot.dto.CheckoutResponse;
import com.example.demochatbot.dto.RentedBookDto;
import com.example.demochatbot.model.Book;
import com.example.demochatbot.model.Category;
import com.example.demochatbot.repository.CategoryRepository;
import com.example.demochatbot.repository.BookRepository;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;

@RestController
@CrossOrigin(originPatterns = "*", allowedHeaders = "*")
@RequestMapping("/api/home")
public class HomeController {

    @Autowired
    private CustomerService customerService;

    @Autowired
    private BookService bookService;

    @Autowired
    private BookRepository bookRepository;

    @Autowired
    private CartService cartService;

    @Autowired
    private EvaluateService evaluateService;

    @Autowired
    private OrderService orderService;

    @Autowired
    private BookmarkService bookmarkService;

    @Autowired
    private TierService tierService;

    @Autowired
    private CategoryRepository categoryRepository;

    /**
     * API lấy danh sách toàn bộ thể loại sách từ cơ sở dữ liệu
     */
    @GetMapping("/categories")
    public ResponseEntity<List<Category>> getCategories() {
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=300, stale-while-revalidate=600")
                .body(categoryRepository.findAll());
    }
    private ResponseEntity<?> requireBookAccess(String bookId) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || "anonymousUser".equals(authentication.getPrincipal())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Vui lòng đăng nhập và thuê sách để đọc toàn văn."));
        }
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0 || !orderService.checkBookAccess(accountId, bookId)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(Map.of("message", "Bạn cần thuê sách để đọc toàn văn tác phẩm."));
            }
            return null;
        } catch (RuntimeException exception) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Vui lòng đăng nhập và thuê sách để đọc toàn văn."));
        }
    }

    private BookDto toPublicBookDto(Book book) {
        BookDto dto = BookDto.fromEntity(book);
        if (dto != null) {
            dto.setPdf_url(null);
            dto.setPdfPublicId(null);
        }
        return dto;
    }

    /**
     * API lấy danh sách sách (Đầy đủ)
     */
    @GetMapping("/books")
    public ResponseEntity<Page<BookDto>> getBooks(
            @RequestParam(value = "categoryId", required = false) Integer categoryId,
            @RequestParam(value = "pageNumber", required = false) Integer pageNumber,
            @RequestParam(value = "page", required = false) Integer page,
            @RequestParam(value = "pageSize", required = false) Integer pageSize,
            @RequestParam(value = "size", required = false) Integer size,
            @PageableDefault(page = 0, size = 20) Pageable pageable) {
        int resolvedPage = pageNumber != null ? pageNumber : (page != null ? page : pageable.getPageNumber());
        int resolvedSize = pageSize != null ? pageSize : (size != null ? size : pageable.getPageSize());
        Pageable resolvedPageable = PageRequest.of(Math.max(0, resolvedPage), Math.max(1, resolvedSize), pageable.getSort());
        Page<BookDto> books = (categoryId == null
                ? bookService.findAllBook(resolvedPageable)
                : bookRepository.findBooksByCategoryId(categoryId, resolvedPageable))
                .map(this::toPublicBookDto);
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(books);
    }

    /**
     * API lấy danh sách sách xu hướng / đọc nhiều nhất
     */
    @GetMapping("/books/trending")
    public ResponseEntity<List<BookBasicDto>> getTrendingBooks(
            @RequestParam(value = "limit", defaultValue = "10") int limit) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(bookService.findTrendingBooks(limit));
    }

    /**
     * API gợi ý sách thuê cùng cho giỏ hàng (Cart Recommendations)
     */
    @GetMapping("/books/recommendations")
    public ResponseEntity<List<BookBasicDto>> getCartRecommendations(
            @RequestParam(value = "cartBookIds", required = false) List<String> cartBookIds,
            @RequestParam(value = "limit", defaultValue = "10") int limit) {
        return ResponseEntity.ok(bookService.findCartRecommendations(cartBookIds, limit));
    }

    @GetMapping("/covers/{fileName}")
    public ResponseEntity<byte[]> getBookCover(@PathVariable("fileName") String fileName) {
        try {
            String safeName = Paths.get(fileName).getFileName().toString();
            Path filePath = Paths.get("uploads", "covers", safeName);
            if (!Files.exists(filePath)) {
                filePath = Paths.get("uploads", safeName);
            }
            if (!Files.exists(filePath)) {
                filePath = Paths.get("src", "main", "resources", "static", "covers", safeName);
            }
            File file = filePath.toFile();
            if (file.exists()) {
                byte[] bytes = Files.readAllBytes(file.toPath());
                return ResponseEntity.ok()
                        .header(HttpHeaders.CONTENT_TYPE, MediaType.IMAGE_JPEG_VALUE)
                        .header(HttpHeaders.CACHE_CONTROL, "max-age=86400")
                        .body(bytes);
            }
        } catch (Exception ignored) {
        }
        return ResponseEntity.notFound().build();
    }

    /**
     * API lấy danh sách thông tin cơ bản của sách (Metadata, không bao gồm link file PDF)
     */
    @GetMapping("/books/basic")
    public ResponseEntity<Page<BookBasicDto>> getBasicBooks(
            @RequestParam(value = "pageNumber", required = false) Integer pageNumber,
            @RequestParam(value = "page", required = false) Integer page,
            @RequestParam(value = "pageSize", required = false) Integer pageSize,
            @RequestParam(value = "size", required = false) Integer size,
            @PageableDefault(page = 0, size = 20) Pageable pageable) {
        int resolvedPage = pageNumber != null ? pageNumber : (page != null ? page : pageable.getPageNumber());
        int resolvedSize = pageSize != null ? pageSize : (size != null ? size : pageable.getPageSize());
        Pageable resolvedPageable = PageRequest.of(Math.max(0, resolvedPage), Math.max(1, resolvedSize), pageable.getSort());
        Page<BookBasicDto> basicBooks = bookService.findAllBasicBooks(resolvedPageable);
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(basicBooks);
    }

    /**
     * API lấy chi tiết đầy đủ của 1 cuốn sách
     */
    @GetMapping("/books/{bookId}")
    public ResponseEntity<?> getBookDetail(@PathVariable("bookId") String bookId) {
        BookDto book = toPublicBookDto(bookService.findBookById(bookId));
        if (book == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body("Không tìm thấy thông tin cuốn sách với mã: " + bookId);
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(book);
    }

    /**
     * API lấy thông tin cơ bản của 1 cuốn sách (Metadata, không kèm link file PDF)
     */
    @GetMapping("/books/{bookId}/basic")
    public ResponseEntity<?> getBookBasicDetail(@PathVariable("bookId") String bookId) {
        BookBasicDto book = bookService.findBookBasicById(bookId);
        if (book == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Không tìm thấy cuốn sách với mã: " + bookId));
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(book);
    }

    /**
     * API lấy danh sách sách cùng tác giả hoặc cùng thể loại (Author / Related Books)
     */
    @GetMapping("/books/{bookId}/author-books")
    public ResponseEntity<List<BookBasicDto>> getAuthorBooks(
            @PathVariable("bookId") String bookId,
            @RequestParam(value = "limit", defaultValue = "8") int limit) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(bookService.findAuthorBooks(bookId, limit));
    }

    /**
     * Return the content route for reader.
     */
    @GetMapping("/books/{bookId}/read-url")
    public ResponseEntity<?> getBookReadUrl(@PathVariable("bookId") String bookId) {
        ResponseEntity<?> denied = requireBookAccess(bookId);
        if (denied != null) return denied;
        try {
            BookDto book = bookService.findBookDetailById(bookId);
            if (book == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("message", "Không tìm thấy cuốn sách với mã: " + bookId));
            }
            String format = book.getFileFormat() != null ? book.getFileFormat().toUpperCase() : "PDF";
            if (book.getPdf_url() != null && book.getPdf_url().toLowerCase().contains(".epub")) {
                format = "EPUB";
            }

            String readUrl = "/api/home/books/" + bookId + "/content";

            return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(Map.of(
                    "book_id", bookId,
                    "readUrl", readUrl,
                    "fileFormat", format,
                    "expiresInSeconds", 0,
                    "message", "Lấy URL đọc sách thành công!"
            ));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", e.getMessage()));
        }
    }

    /**
     * API tải luồng nội dung trực tiếp (PDF / EPUB) để đọc trong giao diện đọc sách
     * Luôn cấu hình Content-Disposition: inline để trình duyệt không kích hoạt tải file về máy
     */
    @GetMapping("/books/{bookId}/content")
    public ResponseEntity<?> getBookContent(@PathVariable("bookId") String bookId) {
        ResponseEntity<?> denied = requireBookAccess(bookId);
        if (denied != null) return denied;
        try {
            Book book = bookService.findBookById(bookId);
            if (book == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("message", "Không tìm thấy cuốn sách với mã: " + bookId));
            }

            String format = book.getFileFormat() != null ? book.getFileFormat().toUpperCase() : "PDF";
            if (book.getPdf_url() != null && book.getPdf_url().toLowerCase().contains(".epub")) {
                format = "EPUB";
            }

            String mediaType = "EPUB".equalsIgnoreCase(format) ? "application/epub+zip" : "application/pdf";
            String fileExt = "EPUB".equalsIgnoreCase(format) ? ".epub" : ".pdf";
            String safeBookName = book.getBookName() != null
                    ? book.getBookName().replaceAll("[^a-zA-Z0-9.-]", "_")
                    : "book";
            String fileName = safeBookName + fileExt;

            // Imported catalog entries identify the original document by its legacy route.
            if (("/api/books/" + bookId + "/content").equals(book.getPdf_url())
                    && bookId.matches("[A-Za-z0-9_-]+")) {
                Resource original = new ClassPathResource("catalog-books/" + bookId + ".epub");
                if (!original.exists()) {
                    return ResponseEntity.status(HttpStatus.NOT_FOUND)
                            .body(Map.of("message", "Chưa tìm thấy tệp gốc của cuốn sách này."));
                }
                return ResponseEntity.ok()
                        .contentType(MediaType.parseMediaType("application/epub+zip"))
                        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + safeBookName + ".epub\"")
                        .body(original);
            }

            String publicId = book.getPdfPublicId();
            // 1. Kiểm tra nếu file lưu ở cục bộ (uploads/)
            Path localFilePath = null;
            if (publicId != null && publicId.startsWith("local:")) {
                String relativePath = publicId.substring("local:".length());
                localFilePath = Paths.get("uploads").resolve(relativePath);
                if (!Files.exists(localFilePath)) {
                    localFilePath = Paths.get("HalmBookBE", "uploads").resolve(relativePath);
                }
            } else if (book.getPdf_url() != null && book.getPdf_url().contains("/uploads/")) {
                String relativePath = book.getPdf_url().substring(book.getPdf_url().indexOf("/uploads/") + "/uploads/".length());
                localFilePath = Paths.get("uploads").resolve(relativePath);
                if (!Files.exists(localFilePath)) {
                    localFilePath = Paths.get("HalmBookBE", "uploads").resolve(relativePath);
                }
            }

            if (localFilePath != null && Files.exists(localFilePath)) {
                Resource resource = new UrlResource(localFilePath.toUri());
                return ResponseEntity.ok()
                        .contentType(MediaType.parseMediaType(mediaType))
                        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                        .body(resource);
            }

            // 2. Nếu file lưu trên Cloudinary
            String targetUrl = null;
            try {
                targetUrl = bookService.getBookReadUrl(bookId);
            } catch (Exception ignored) {}
            if (targetUrl == null || targetUrl.trim().isEmpty()) {
                targetUrl = book.getPdf_url();
            }

            if (targetUrl != null && !targetUrl.trim().isEmpty()) {
                try {
                    java.net.URL url = java.net.URI.create(targetUrl).toURL();
                    java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);

                    int status = conn.getResponseCode();
                    if (status >= 200 && status < 300) {
                        byte[] data = conn.getInputStream().readAllBytes();
                        conn.disconnect();
                        return ResponseEntity.ok()
                                .contentType(MediaType.parseMediaType(mediaType))
                                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                                .body(data);
                    }
                    conn.disconnect();
                } catch (Exception ex) {
                    System.err.println("Lỗi nạp file từ targetUrl " + targetUrl + ": " + ex.getMessage());
                }
            }

            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Nội dung sách không khả dụng hoặc file chưa được tải lên."));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi nạp file nội dung sách: " + e.getMessage()));
        }
    }

    @GetMapping("/customer/info")
    public ResponseEntity<?> getCustomerInfo() {
        try {
            int accountId = customerService.getCurrentAccountId();
            Customer customer = customerService.findCustomerById(accountId);
            if (customer == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body("Không tìm thấy thông tin khách hàng!");
            }
            try {
                tierService.getCustomerTierSummary(customer.getCustomer_id());
                // Tải lại đối tượng khách hàng mới nhất kèm liên kết hạng hội viên đã lưu
                Customer updated = customerService.findCustomerById(accountId);
                if (updated != null) {
                    customer = updated;
                }
            } catch (Exception ignored) {}
            return new ResponseEntity<>(customer, HttpStatus.OK);
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(e.getMessage());
        }
    }

    @PutMapping("/customer/edit")
    public ResponseEntity<?> editCustomer(@RequestBody Customer customerDetails) {
        try {
            int accountId = customerService.getCurrentAccountId();
            Customer customer = customerService.editCustomer(accountId, customerDetails);
            System.out.println("Chỉnh sửa thông tin thành công: " + customer.getCustomerName());
            return new ResponseEntity<>(customer, HttpStatus.OK);
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(e.getMessage());
        }
    }

    @PostMapping("/customer/change-password")
    public ResponseEntity<?> changePassword(@RequestBody ChangePasswordRequest request) {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(java.util.Map.of("message", "Vui lòng đăng nhập để đổi mật khẩu!"));
            }

            if (request.getOldPassword() == null || request.getOldPassword().trim().isEmpty()) {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(java.util.Map.of("message", "Vui lòng nhập mật khẩu hiện tại!"));
            }

            if (request.getNewPassword() == null || request.getNewPassword().trim().length() < 6) {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(java.util.Map.of("message", "Mật khẩu mới phải có ít nhất 6 ký tự!"));
            }

            if (request.getConfirmPassword() != null && !request.getNewPassword().equals(request.getConfirmPassword())) {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(java.util.Map.of("message", "Mật khẩu xác nhận không khớp!"));
            }

            customerService.changePassword(accountId, request.getOldPassword(), request.getNewPassword());
            return ResponseEntity.ok(java.util.Map.of("success", true, "message", "Đổi mật khẩu thành công!"));
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(java.util.Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(java.util.Map.of("success", false, "message", "Lỗi xử lý đổi mật khẩu: " + e.getMessage()));
        }
    }

    @PostMapping("/cart/add")
    public ResponseEntity<?> addToCart(@RequestBody AddToCartRequest request) {
        try {
            cartService.addToCart(request);
            int count = cartService.getCartItemCount();
            return ResponseEntity.ok(Map.of(
                    "message", "Thêm sách vào giỏ hàng thành công!",
                    "cartCount", count
            ));
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        }
    }

    @GetMapping("/cart/items")
    public ResponseEntity<?> getCartItems() {
        try {
            List<CartItemDto> items = cartService.getCartItems();
            return ResponseEntity.ok(items);
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        }
    }

    @GetMapping("/cart/count")
    public ResponseEntity<?> getCartCount() {
        try {
            int count = cartService.getCartItemCount();
            return ResponseEntity.ok(Map.of("cartCount", count));
        } catch (Exception e) {
            return ResponseEntity.ok(Map.of("cartCount", 0));
        }
    }

    @DeleteMapping("/cart/items/{cartItemId}")
    public ResponseEntity<?> removeFromCart(@PathVariable("cartItemId") int cartItemId) {
        try {
            cartService.removeFromCart(cartItemId);
            int count = cartService.getCartItemCount();
            return ResponseEntity.ok(Map.of(
                    "message", "Đã xóa sách khỏi giỏ hàng!",
                    "cartCount", count
            ));
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        }
    }

    /**
     * API lấy danh sách cảm nhận / đánh giá của 1 cuốn sách
     */
    @GetMapping("/books/{bookId}/evaluates")
    public ResponseEntity<List<EvaluateDto>> getBookEvaluates(@PathVariable("bookId") String bookId) {
        List<EvaluateDto> evaluates = evaluateService.getEvaluatesByBookId(bookId);
        return ResponseEntity.ok(evaluates);
    }

    /**
     * API kiểm tra tiến độ đọc thực tế và điều kiện đánh giá sách (>= 50%)
     */
    @GetMapping({"/books/{bookId}/reading-progress", "/books/{bookId}/evaluate-eligibility"})
    public ResponseEntity<?> getBookReadingProgressAndEligibility(@PathVariable("bookId") String bookId) {
        try {
            Integer accountId = null;
            try {
                int resolved = customerService.getCurrentAccountId();
                if (resolved > 0) {
                    accountId = resolved;
                }
            } catch (Exception ignored) {}

            if (accountId == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                        .body(Map.of(
                                "code", "AUTH_REQUIRED",
                                "authenticated", false,
                                "canEvaluate", false,
                                "readingPercentage", 0.0,
                                "requiredPercentage", 50.0,
                                "message", "Vui lòng đăng nhập để kiểm tra tiến độ đọc và đánh giá sách."
                        ));
            }

            EvaluateService.EvaluateEligibility eligibility = evaluateService.checkEvaluateEligibility(bookId, accountId);
            if (!eligibility.authenticated()) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                        .body(Map.of(
                                "code", "AUTH_REQUIRED",
                                "authenticated", false,
                                "canEvaluate", false,
                                "readingPercentage", 0.0,
                                "requiredPercentage", 50.0,
                                "message", "Vui lòng đăng nhập để kiểm tra tiến độ đọc và đánh giá sách."
                        ));
            }

            return ResponseEntity.ok()
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                    .body(Map.of(
                            "authenticated", true,
                            "bookId", eligibility.bookId(),
                            "bookTitle", eligibility.bookTitle(),
                            "hasReadRecord", eligibility.hasReadRecord(),
                            "currentPage", eligibility.currentPage(),
                            "totalPages", eligibility.totalPages(),
                            "readingPercentage", eligibility.readingPercentage(),
                            "requiredPercentage", eligibility.requiredPercentage(),
                            "canEvaluate", eligibility.canEvaluate()
                    ));
        } catch (org.springframework.web.server.ResponseStatusException e) {
            return ResponseEntity.status(e.getStatusCode())
                    .body(Map.of("message", e.getReason() != null ? e.getReason() : "Không thể kiểm tra tiến độ đọc."));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi kiểm tra tiến độ đọc: " + e.getMessage()));
        }
    }

    /**
     * API gửi đánh giá sách mới (kèm số sao 1-5 và nội dung cảm nhận)
     * Chỉ chấp nhận khi người dùng đã đăng nhập và tiến độ đọc đạt từ 50% trở lên.
     * Thưởng +5 Khoai cho người đọc khi đánh giá thành công.
     */
    @PostMapping("/books/{bookId}/evaluates")
    public ResponseEntity<?> createBookEvaluate(
            @PathVariable("bookId") String bookId,
            @RequestBody EvaluateCreateRequest request) {
        try {
            if (request == null) {
                request = new EvaluateCreateRequest();
            }
            request.setBookId(bookId);

            Integer accountId = null;
            try {
                int resolved = customerService.getCurrentAccountId();
                if (resolved > 0) {
                    accountId = resolved;
                }
            } catch (Exception ignored) {}

            if (accountId == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of(
                                "code", "AUTH_REQUIRED",
                                "canEvaluate", false,
                                "message", "Vui lòng đăng nhập để đánh giá sách."
                        ));
            }

            EvaluateService.EvaluateEligibility eligibility = evaluateService.checkEvaluateEligibility(bookId, accountId);
            if (!eligibility.canEvaluate()) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(Map.of(
                                "code", "INSUFFICIENT_READING_PROGRESS",
                                "canEvaluate", false,
                                "readingPercentage", eligibility.readingPercentage(),
                                "requiredPercentage", eligibility.requiredPercentage(),
                                "message", "Quý khách chưa thể đánh giá sách \"" + eligibility.bookTitle() + "\" vào thời điểm hiện tại."
                        ));
            }

            EvaluateDto created = evaluateService.createEvaluate(request, accountId);
            return ResponseEntity.status(HttpStatus.CREATED).body(created);
        } catch (org.springframework.web.server.ResponseStatusException e) {
            return ResponseEntity.status(e.getStatusCode())
                    .body(Map.of(
                            "code", e.getStatusCode().value() == 403 ? "INSUFFICIENT_READING_PROGRESS" : "EVALUATE_REJECTED",
                            "canEvaluate", false,
                            "message", e.getReason() != null ? e.getReason() : "Không thể gửi đánh giá."
                    ));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi gửi đánh giá: " + e.getMessage()));
        }
    }

    /**
     * API thích (like) 1 đánh giá
     */
    @PostMapping("/evaluates/{evaluateId}/like")
    public ResponseEntity<?> likeEvaluate(@PathVariable("evaluateId") int evaluateId) {
        try {
            int likes = evaluateService.likeEvaluate(evaluateId);
            return ResponseEntity.ok(Map.of("likesCount", likes));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        }
    }

    /**
     * API thực hiện thanh toán thuê sách bằng Khoai Tây
     */
    @PostMapping("/checkout")
    public ResponseEntity<?> checkoutWithPotato(@Valid @RequestBody CheckoutRequest request) {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("message", "Vui lòng đăng nhập để thực hiện thanh toán thuê sách!"));
            }

            CheckoutResponse response = orderService.checkoutWithPotato(accountId, request);
            return ResponseEntity.ok(response);
        } catch (org.springframework.web.server.ResponseStatusException e) {
            throw e;
        } catch (IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", e.getMessage()));
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi xử lý thanh toán: " + e.getMessage()));
        }
    }

    /**
     * API lấy danh sách các cuốn sách đang sở hữu/thuê trong Tủ Sách Cá Nhân
     */
    @GetMapping("/bookshelf")
    public ResponseEntity<?> getCustomerBookshelf() {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("message", "Vui lòng đăng nhập để xem Tủ Sách Cá Nhân!"));
            }

            List<RentedBookDto> bookshelf = orderService.getCustomerBookshelf(accountId);
            return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(bookshelf);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi khi tải tủ sách: " + e.getMessage()));
        }
    }

    /**
     * API kiểm tra quyền đọc toàn bộ của 1 cuốn sách
     */
    @GetMapping("/bookshelf/check/{bookId}")
    public ResponseEntity<?> checkBookAccess(@PathVariable("bookId") String bookId) {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(Map.of("hasAccess", false));
            }
            boolean hasAccess = orderService.checkBookAccess(accountId, bookId);
            return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(Map.of("hasAccess", hasAccess));
        } catch (Exception e) {
            return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(Map.of("hasAccess", false));
        }
    }

    /**
     * API lay danh sach ghi chu & bookmark cua cuon sach
     */
    @GetMapping("/books/{bookId}/bookmarks")
    public ResponseEntity<?> getBookBookmarks(@PathVariable("bookId") String bookId) {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.ok(List.of());
            }
            List<ReadingNoteBookmarkDto> bookmarks = bookmarkService.getBookmarksByBook(accountId, bookId);
            return ResponseEntity.ok(bookmarks);
        } catch (Exception e) {
            return ResponseEntity.ok(List.of());
        }
    }

    /**
     * API luu ghi chu / bookmark moi cho cuon sach
     */
    @PostMapping("/books/{bookId}/bookmarks")
    public ResponseEntity<?> createBookBookmark(
            @PathVariable("bookId") String bookId,
            @RequestBody ReadingNoteBookmarkRequest request) {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("message", "Vui long dang nhap de luu ghi chu!"));
            }
            if (request == null) {
                request = new ReadingNoteBookmarkRequest();
            }
            request.setBookId(bookId);
            ReadingNoteBookmarkDto created = bookmarkService.createBookmark(accountId, request);
            return ResponseEntity.status(HttpStatus.CREATED).body(created);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Loi khi luu ghi chu: " + e.getMessage()));
        }
    }

    /**
     * API xoa ghi chu / bookmark
     */
    @DeleteMapping("/books/bookmarks/{noteId}")
    public ResponseEntity<?> deleteBookBookmark(@PathVariable("noteId") int noteId) {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("message", "Vui long dang nhap!"));
            }
            boolean deleted = bookmarkService.deleteBookmark(accountId, noteId);
            if (deleted) {
                return ResponseEntity.ok(Map.of("message", "Da xoa ghi chu thanh cong!"));
            }
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Khong tim thay ghi chu can xoa!"));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Loi khi xoa ghi chu: " + e.getMessage()));
        }
    }
}
