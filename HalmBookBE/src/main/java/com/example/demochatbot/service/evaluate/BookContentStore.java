package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.service.data.UploadStorage;

import com.example.demochatbot.model.Book;
import com.example.demochatbot.service.book.BookService;
import org.springframework.core.io.*;
import org.springframework.stereotype.Component;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.HexFormat;

/** Resolve the original book, never a sample belonging to another title. */
@Component
public class BookContentStore {
    @org.springframework.beans.factory.annotation.Autowired
    private UploadStorage uploads = UploadStorage.local();
    public static final int TRIAL_PAGE_LIMIT = 3;

    public byte[] previewSource(Book book, BookService bookService) throws IOException {
        Resource original = localResource(book);
        if (original == null) return fetchRemoteBookBytes(book, bookService);
        try (var input = original.getInputStream()) {
            return input.readAllBytes();
        }
    }

    public byte[] fetchRemoteBookBytes(Book book, BookService bookService) {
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
            // Unavailable remote files use the same metadata preview as the reader.
        }
        return null;
    }

    public Resource localResource(Book book) {
        String source = book.getPdfPublicId();
        String url = book.getPdf_url();
        String relative = source != null && source.startsWith("local:") ? source.substring(6) : null;
        if (relative == null && url != null && url.contains("/uploads/"))
            relative = url.substring(url.indexOf("/uploads/") + 9).split("[?#]", 2)[0];
        if (relative != null) {
            try {
                Path file = uploads.find(relative);
                return Files.isRegularFile(file) ? new FileSystemResource(file) : null;
            } catch (IllegalArgumentException invalidPath) {
                return null;
            }
        }
        String id = book.getBook_id();
        if (id != null && id.matches("[A-Za-z0-9_-]+") &&
                ("/api/books/" + id + "/content").equals(url)) {
            Resource original = new ClassPathResource("catalog-books/" + id + ".epub");
            if (original.exists()) return original;
        }
        return null;
    }

    public boolean isEpub(Book book) {
        String url = book.getPdf_url();
        return "EPUB".equalsIgnoreCase(book.getFileFormat()) ||
            (url != null && (url.toLowerCase().matches(".*\\.epub(?:[?#].*)?$") ||
                url.equals("/api/books/" + book.getBook_id() + "/content")));
    }

    public String version(Book book) {
        Resource resource = localResource(book);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            if (resource != null) {
                try (InputStream input = new DigestInputStream(resource.getInputStream(), digest)) {
                    input.transferTo(OutputStream.nullOutputStream());
                }
            } else {
                // Remote legacy PDF metadata is updated whenever its upload is replaced.
                digest.update((book.getPdf_url() + "|" + book.getPdfPublicId() + "|" + book.getUpdatedAt())
                    .getBytes(StandardCharsets.UTF_8));
            }
            return HexFormat.of().formatHex(digest.digest()).substring(0, 48);
        } catch (IOException | NoSuchAlgorithmException ex) {
            throw new IllegalStateException("Không thể xác định phiên bản nội dung sách.", ex);
        }
    }
}
