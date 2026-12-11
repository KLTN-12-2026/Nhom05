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

import java.awt.Color;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;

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

    private boolean isPubliclyVisible(Book book) {
        if (book == null) return false;
        String status = book.getStatus();
        return status == null || status.trim().isEmpty() || "PUBLISHED".equalsIgnoreCase(status.trim());
    }

    private BookDto toPublicBookDto(Book book) {
        if (!isPubliclyVisible(book)) return null;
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
                ? bookService.findPublishedBooks(resolvedPageable)
                : bookRepository.findPublishedBooksByCategoryId(categoryId, resolvedPageable))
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
        Page<BookBasicDto> basicBooks = bookService.findPublishedBasicBooks(resolvedPageable);
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60, stale-while-revalidate=120")
                .body(basicBooks);
    }

    /**
     * API lấy chi tiết đầy đủ của 1 cuốn sách
     */
    @GetMapping("/books/{bookId}")
    public ResponseEntity<?> getBookDetail(@PathVariable("bookId") String bookId) {
        Book entity = bookService.findBookById(bookId);
        BookDto book = toPublicBookDto(entity);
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
        Book entity = bookService.findBookById(bookId);
        if (!isPubliclyVisible(entity)) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Không tìm thấy cuốn sách với mã: " + bookId));
        }
        BookBasicDto book = BookBasicDto.fromEntity(entity);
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
        ResponseEntity<?> denied = checkReadingPermission(bookId);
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
        ResponseEntity<?> denied = checkReadingPermission(bookId);
        if (denied != null) return denied;
        try {
            Book book = bookService.findBookById(bookId);
            if (book == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("message", "Không tìm thấy cuốn sách với mã: " + bookId));
            }

            String format = resolveBookFormat(book);
            String mediaType = "EPUB".equalsIgnoreCase(format) ? "application/epub+zip" : "application/pdf";
            String fileName = buildInlineFileName(book, format);

            Path localFilePath = resolveLocalBookPath(book);
            if (localFilePath != null && Files.exists(localFilePath)) {
                Resource resource = new UrlResource(localFilePath.toUri());
                return ResponseEntity.ok()
                        .contentType(MediaType.parseMediaType(mediaType))
                        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                        .body(resource);
            }

            byte[] remoteBytes = fetchRemoteBookBytes(book);
            if (remoteBytes != null) {
                return ResponseEntity.ok()
                        .contentType(MediaType.parseMediaType(mediaType))
                        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                        .body(remoteBytes);
            }

            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Nội dung sách không khả dụng hoặc file chưa được tải lên."));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi nạp file nội dung sách: " + e.getMessage()));
        }
    }

    /**
     * Public trial preview endpoint for guests and non-renters: returns only the first trial pages (PDF)
     * or opening chapters (EPUB) so users can preview published books without exposing full content.
     */
    @GetMapping("/books/{bookId}/trial-content")
    public ResponseEntity<?> getBookTrialContent(@PathVariable("bookId") String bookId) {
        try {
            Book book = bookService.findBookById(bookId);
            if (!isPubliclyVisible(book)) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("message", "Không tìm thấy cuốn sách với mã: " + bookId));
            }

            byte[] rawBytes = null;
            Path localFilePath = resolveLocalBookPath(book);
            if (localFilePath != null && Files.exists(localFilePath)) {
                rawBytes = Files.readAllBytes(localFilePath);
            } else {
                rawBytes = fetchRemoteBookBytes(book);
            }

            if (rawBytes == null || rawBytes.length == 0) {
                byte[] previewPdf = buildMetadataPreviewPdf(book);
                String previewName = "trial_" + buildInlineFileName(book, "PDF");
                return ResponseEntity.ok()
                        .contentType(MediaType.APPLICATION_PDF)
                        .header(HttpHeaders.CACHE_CONTROL, "public, max-age=300")
                        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + previewName + "\"")
                        .header("X-Trial-Pages", "2")
                        .header("X-Total-Pages", "2")
                        .body(previewPdf);
            }

            boolean isPdf = rawBytes.length >= 4 && rawBytes[0] == 0x25 && rawBytes[1] == 0x50
                    && rawBytes[2] == 0x44 && rawBytes[3] == 0x46;
            boolean isZip = rawBytes.length >= 2 && rawBytes[0] == 0x50 && rawBytes[1] == 0x4B;
            String format = isZip ? "EPUB" : (isPdf ? "PDF" : resolveBookFormat(book));
            String mediaType = "EPUB".equalsIgnoreCase(format) ? "application/epub+zip" : "application/pdf";
            String fileName = "trial_" + buildInlineFileName(book, format);

            if ("PDF".equalsIgnoreCase(format)) {
                try (PDDocument fullDoc = Loader.loadPDF(rawBytes);
                     PDDocument trialDoc = new PDDocument();
                     ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    int totalPages = fullDoc.getNumberOfPages();
                    int trialCount = Math.min(totalPages, Math.min(10, Math.max(3, (int) Math.ceil(totalPages * 0.1))));
                    for (int i = 0; i < trialCount; i++) {
                        trialDoc.addPage(fullDoc.getPage(i));
                    }
                    trialDoc.save(out);
                    return ResponseEntity.ok()
                            .contentType(MediaType.parseMediaType(mediaType))
                            .header(HttpHeaders.CACHE_CONTROL, "public, max-age=300")
                            .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                            .header("X-Trial-Pages", String.valueOf(trialCount))
                            .header("X-Total-Pages", String.valueOf(totalPages))
                            .body(out.toByteArray());
                }
            }

            byte[] trialEpub = buildTrialEpub(rawBytes, 3);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType(mediaType))
                    .header(HttpHeaders.CACHE_CONTROL, "public, max-age=300")
                    .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                    .body(trialEpub);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "Lỗi tạo bản đọc thử: " + e.getMessage()));
        }
    }

    private String resolveBookFormat(Book book) {
        String format = book.getFileFormat() != null ? book.getFileFormat().toUpperCase() : "PDF";
        if (book.getPdf_url() != null && book.getPdf_url().toLowerCase().contains(".epub")) {
            format = "EPUB";
        }
        return format;
    }

    private String buildInlineFileName(Book book, String format) {
        String fileExt = "EPUB".equalsIgnoreCase(format) ? ".epub" : ".pdf";
        String safeBookName = book.getBookName() != null
                ? book.getBookName().replaceAll("[^a-zA-Z0-9.-]", "_")
                : "book";
        return safeBookName + fileExt;
    }

    private Path resolveLocalBookPath(Book book) {
        String publicId = book.getPdfPublicId();
        if (publicId != null && publicId.startsWith("local:")) {
            String relativePath = publicId.substring("local:".length());
            Path path = Paths.get("uploads").resolve(relativePath);
            if (!Files.exists(path)) {
                path = Paths.get("HalmBookBE", "uploads").resolve(relativePath);
            }
            return path;
        }
        if (book.getPdf_url() != null && book.getPdf_url().contains("/uploads/")) {
            String relativePath = book.getPdf_url().substring(book.getPdf_url().indexOf("/uploads/") + "/uploads/".length());
            Path path = Paths.get("uploads").resolve(relativePath);
            if (!Files.exists(path)) {
                path = Paths.get("HalmBookBE", "uploads").resolve(relativePath);
            }
            return path;
        }
        return null;
    }

    private byte[] fetchRemoteBookBytes(Book book) {
        String targetUrl = null;
        try {
            targetUrl = bookService.getBookReadUrl(book.getBook_id());
        } catch (Exception ignored) {}
        if (targetUrl == null || targetUrl.trim().isEmpty()) {
            targetUrl = book.getPdf_url();
        }
        if (targetUrl == null || targetUrl.trim().isEmpty()) {
            return null;
        }
        try {
            java.net.URL url = java.net.URI.create(targetUrl).toURL();
            java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            int status = conn.getResponseCode();
            if (status >= 200 && status < 300) {
                byte[] data = conn.getInputStream().readAllBytes();
                conn.disconnect();
                return data;
            }
            conn.disconnect();
        } catch (Exception ex) {
            System.err.println("Lỗi nạp file từ targetUrl " + targetUrl + ": " + ex.getMessage());
        }
        return null;
    }

    private byte[] buildTrialEpub(byte[] fullEpubBytes, int maxContentChapters) throws Exception {
        final String stubHtml = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                + "<html xmlns=\"http://www.w3.org/1999/xhtml\"><head><title>Đọc thử HALM BOOK</title></head>"
                + "<body style=\"font-family:sans-serif;padding:2rem;text-align:center;\">"
                + "<h2>Hết giới hạn bản đọc thử</h2>"
                + "<p>Vui lòng thuê hoặc mua sách để đọc tiếp toàn bộ nội dung tác phẩm trên HALM BOOK.</p>"
                + "</body></html>";
        byte[] stubBytes = stubHtml.getBytes(StandardCharsets.UTF_8);

        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(fullEpubBytes));
             ByteArrayOutputStream baos = new ByteArrayOutputStream();
             ZipOutputStream zos = new ZipOutputStream(baos)) {
            ZipEntry entry;
            int chapterCount = 0;
            while ((entry = zis.getNextEntry()) != null) {
                if (entry.isDirectory()) continue;
                String name = entry.getName();
                byte[] entryBytes = zis.readAllBytes();
                String lower = name.toLowerCase(java.util.Locale.ROOT);
                boolean isHtmlChapter = (lower.endsWith(".xhtml") || lower.endsWith(".html") || lower.endsWith(".htm"))
                        && !lower.endsWith("nav.xhtml") && !lower.endsWith("toc.xhtml")
                        && !lower.endsWith("title.xhtml") && !lower.endsWith("cover.xhtml")
                        && !lower.endsWith("about.xhtml");
                if (isHtmlChapter) {
                    chapterCount++;
                    if (chapterCount > maxContentChapters) {
                        entryBytes = stubBytes;
                    }
                }
                ZipEntry outEntry = new ZipEntry(name);
                if ("mimetype".equalsIgnoreCase(name)) {
                    outEntry.setMethod(ZipEntry.STORED);
                    outEntry.setSize(entryBytes.length);
                    CRC32 crc = new CRC32();
                    crc.update(entryBytes);
                    outEntry.setCrc(crc.getValue());
                }
                zos.putNextEntry(outEntry);
                zos.write(entryBytes);
                zos.closeEntry();
            }
            zos.finish();
            return baos.toByteArray();
        }
    }

    private byte[] buildMetadataPreviewPdf(Book book) throws Exception {
        try (PDDocument doc = new PDDocument();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            boolean unicodeSupported = false;
            PDFont regularFont = null;
            PDFont boldFont = null;

            String[] regularCandidates = {
                "C:\\Windows\\Fonts\\segoeui.ttf",
                "C:\\Windows\\Fonts\\arial.ttf",
                "C:\\Windows\\Fonts\\times.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
            };
            String[] boldCandidates = {
                "C:\\Windows\\Fonts\\segoeuib.ttf",
                "C:\\Windows\\Fonts\\arialbd.ttf",
                "C:\\Windows\\Fonts\\timesbd.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
            };

            for (String path : regularCandidates) {
                File f = new File(path);
                if (f.isFile()) {
                    regularFont = PDType0Font.load(doc, f);
                    unicodeSupported = true;
                    break;
                }
            }
            for (String path : boldCandidates) {
                File f = new File(path);
                if (f.isFile()) {
                    boldFont = PDType0Font.load(doc, f);
                    break;
                }
            }
            if (regularFont == null) {
                regularFont = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            }
            if (boldFont == null) {
                boldFont = unicodeSupported ? regularFont : new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
            }

            final boolean keepUnicode = unicodeSupported;
            String title = safePdfText(book.getBookName(), "Tác phẩm trên HALM BOOK", keepUnicode);
            String author = safePdfText(book.getAuthor(), "HALM BOOK", keepUnicode);
            String publisher = safePdfText(book.getPublisher(), "NXB HALM BOOK", keepUnicode);
            String category = (book.getCategory() != null && book.getCategory().getCategory_name() != null)
                    ? safePdfText(book.getCategory().getCategory_name(), "Tổng hợp", keepUnicode)
                    : safePdfText(null, "Tổng hợp", keepUnicode);
            String yearText = book.getYearOfPublished() != null ? String.valueOf(book.getYearOfPublished()) : "Đang cập nhật";
            String desc = safePdfText(book.getDescription(),
                    "Tác phẩm hiện có sẵn thông tin giới thiệu và gói thuê đọc bản quyền trên nền tảng HALM BOOK.", keepUnicode);
            String note = safePdfText(
                    "Lưu ý: Đây là bản đọc thử tóm tắt nội dung tác phẩm. Tệp Ebook PDF/EPUB đầy đủ đang được nhà xuất bản cập nhật lên máy chủ.",
                    "", keepUnicode);

            // Page 1: Cover / Metadata & Synopsis
            PDPage page1 = new PDPage(PDRectangle.A4);
            doc.addPage(page1);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page1)) {
                float pageW = page1.getMediaBox().getWidth();
                float margin = 56f;
                float contentW = pageW - margin * 2;
                float y = page1.getMediaBox().getHeight() - 56f;

                cs.setNonStrokingColor(new Color(128, 24, 34));
                cs.addRect(margin, y - 4f, contentW, 4f);
                cs.fill();
                y -= 26f;

                y = drawPdfParagraph(cs, boldFont, 11f, new Color(128, 24, 34),
                        safePdfText("HALM BOOK  |  BẢN ĐỌC THỬ GIỚI THIỆU", "", keepUnicode),
                        margin, y, contentW, 16f);
                y -= 10f;

                y = drawPdfParagraph(cs, boldFont, 22f, new Color(30, 27, 24), title, margin, y, contentW, 30f);
                y -= 8f;

                y = drawPdfParagraph(cs, regularFont, 13f, new Color(85, 78, 72),
                        safePdfText("Tác giả: ", "", keepUnicode) + author, margin, y, contentW, 19f);
                y = drawPdfParagraph(cs, regularFont, 11f, new Color(105, 98, 92),
                        safePdfText("Thể loại: ", "", keepUnicode) + category
                                + safePdfText("   |   NXB: ", "", keepUnicode) + publisher
                                + safePdfText("   |   Năm XB: ", "", keepUnicode) + safePdfText(yearText, "", keepUnicode),
                        margin, y, contentW, 17f);
                y -= 18f;

                cs.setNonStrokingColor(new Color(230, 222, 212));
                cs.addRect(margin, y, contentW, 1f);
                cs.fill();
                y -= 24f;

                y = drawPdfParagraph(cs, boldFont, 13f, new Color(128, 24, 34),
                        safePdfText("GIỚI THIỆU & NỘI DUNG MỞ ĐẦU", "", keepUnicode), margin, y, contentW, 20f);
                y -= 8f;

                y = drawPdfParagraph(cs, regularFont, 12f, new Color(38, 35, 32), desc, margin, y, contentW, 20f);
                y -= 24f;

                drawPdfParagraph(cs, regularFont, 10.5f, new Color(115, 105, 95), note, margin, Math.max(y, 120f), contentW, 16f);
                drawPdfParagraph(cs, regularFont, 9.5f, new Color(130, 125, 120),
                        safePdfText("Trang 1 / 2  •  Chế độ đọc thử công khai dành cho bạn đọc HALM BOOK", "", keepUnicode),
                        margin, 44f, contentW, 14f);
            }

            // Page 2: Preview highlights & Next steps
            PDPage page2 = new PDPage(PDRectangle.A4);
            doc.addPage(page2);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page2)) {
                float pageW = page2.getMediaBox().getWidth();
                float margin = 56f;
                float contentW = pageW - margin * 2;
                float y = page2.getMediaBox().getHeight() - 64f;

                y = drawPdfParagraph(cs, boldFont, 15f, new Color(128, 24, 34),
                        safePdfText("KHÁM PHÁ TÁC PHẨM: ", "", keepUnicode) + title, margin, y, contentW, 22f);
                y -= 12f;

                String body2 = safePdfText(
                        "Tác phẩm \"" + book.getBookName() + "\" của tác giả " + (book.getAuthor() != null ? book.getAuthor() : "HALM BOOK")
                                + " là một trong những đầu sách nổi bật thuộc danh mục " + category + ".\n\n"
                                + "Khi thuê hoặc sở hữu sách trên HALM BOOK, bạn sẽ được mở khóa toàn bộ nội dung bản quyền, lưu tiến độ đọc tự động, tạo ghi chú đánh dấu trang và sử dụng trợ lý AI tóm tắt theo chương.",
                        "", keepUnicode);
                y = drawPdfParagraph(cs, regularFont, 12f, new Color(38, 35, 32), body2, margin, y, contentW, 20f);
                y -= 20f;

                String callout = safePdfText(
                        "Hết giới hạn bản đọc thử 2 trang đầu. Nhấn nút 'Thuê Sách Để Đọc Trọn Vẹn' ở thanh bên phải để quay lại trang chi tiết và chọn gói thuê phù hợp.",
                        "", keepUnicode);
                drawPdfParagraph(cs, boldFont, 11.5f, new Color(128, 24, 34), callout, margin, y, contentW, 18f);

                drawPdfParagraph(cs, regularFont, 9.5f, new Color(130, 125, 120),
                        safePdfText("Trang 2 / 2  •  HALM BOOK E-Library", "", keepUnicode),
                        margin, 44f, contentW, 14f);
            }

            doc.save(out);
            return out.toByteArray();
        }
    }

    private float drawPdfParagraph(PDPageContentStream cs, PDFont font, float fontSize, Color color,
                                   String text, float x, float startY, float maxWidth, float lineHeight) throws Exception {
        cs.setNonStrokingColor(color);
        float y = startY;
        String[] paragraphs = (text == null ? "" : text).split("\\r?\\n");
        for (String paragraph : paragraphs) {
            if (paragraph.trim().isEmpty()) {
                y -= lineHeight * 0.6f;
                continue;
            }
            List<String> lines = wrapPdfLine(font, fontSize, paragraph.trim(), maxWidth);
            for (String line : lines) {
                if (y < 70f) break;
                cs.beginText();
                cs.setFont(font, fontSize);
                cs.newLineAtOffset(x, y);
                cs.showText(line);
                cs.endText();
                y -= lineHeight;
            }
        }
        return y;
    }

    private List<String> wrapPdfLine(PDFont font, float fontSize, String text, float maxWidth) throws Exception {
        String safeLine = sanitizeForFont(font, text);
        List<String> lines = new ArrayList<>();
        String[] words = safeLine.split("\\s+");
        StringBuilder current = new StringBuilder();
        for (String word : words) {
            if (word.isEmpty()) continue;
            String candidate = current.length() == 0 ? word : current + " " + word;
            float width = font.getStringWidth(candidate) / 1000f * fontSize;
            if (width <= maxWidth) {
                current = new StringBuilder(candidate);
            } else {
                if (current.length() > 0) {
                    lines.add(current.toString());
                }
                current = new StringBuilder(word);
            }
        }
        if (current.length() > 0) {
            lines.add(current.toString());
        }
        return lines;
    }

    private String sanitizeForFont(PDFont font, String text) {
        if (text == null || text.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(text.length());
        text.codePoints().forEach(cp -> {
            String ch = new String(Character.toChars(cp));
            try {
                font.getStringWidth(ch);
                sb.append(ch);
            } catch (Exception ignored) {
                // Skip glyphs not supported by the loaded PDF font (e.g. emojis)
            }
        });
        return sb.toString();
    }

    private String safePdfText(String input, String fallback, boolean keepUnicode) {
        String raw = (input == null || input.trim().isEmpty()) ? fallback : input.trim();
        if (raw == null) raw = "";
        raw = raw.replace('\t', ' ').replaceAll("[\\p{Cntrl}&&[^\\r\\n]]", " ");
        if (keepUnicode) {
            return raw;
        }
        String normalized = Normalizer.normalize(raw, Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D');
        return normalized.replaceAll("[^\\x20-\\x7E\\r\\n]", " ");
    }

    private ResponseEntity<?> checkReadingPermission(String bookId) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof org.springframework.security.authentication.AnonymousAuthenticationToken) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                    .body(Map.of("message", "Vui lòng đăng nhập để đọc sách."));
        }
        int accountId = customerService.getCurrentAccountId();
        if (!orderService.checkBookAccess(accountId, bookId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                    .body(Map.of("message", "Bạn chưa có quyền đọc sách hoặc quyền đọc đã hết hạn/bị thu hồi."));
        }
        return null;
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
            Integer cartItemId = cartService.addToCartReturningId(request);
            int count = cartService.getCartItemCount();
            Map<String, Object> body = new java.util.LinkedHashMap<>();
            body.put("message", "Thêm sách vào giỏ hàng thành công!");
            body.put("cartCount", count);
            if (cartItemId != null) body.put("cartItemId", cartItemId);
            return ResponseEntity.ok(body);
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", e.getMessage()));
        }
    }

    @GetMapping("/cart/items")
    public ResponseEntity<?> getCartItems() {
        try {
            List<CartItemDto> items = cartService.getCartItems();
            return ResponseEntity.ok(items);
        } catch (org.springframework.security.access.AccessDeniedException | org.springframework.web.server.ResponseStatusException e) {
            throw e;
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
