package com.example.demochatbot.service.bookmark;

import com.example.demochatbot.model.Book;
import com.example.demochatbot.service.book.BookService;
import com.example.demochatbot.service.evaluate.BookContentStore;
import com.example.demochatbot.service.evaluate.EpubPreview;
import org.apache.pdfbox.Loader;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.text.Normalizer;
import java.util.List;

import static com.example.demochatbot.service.evaluate.BookContentStore.TRIAL_PAGE_LIMIT;

/** A page in the public excerpt. Never change the original location stored for a rental. */
record NotePreview(int count, List<String> epubPages) {
    static NotePreview of(Book book, BookContentStore store, BookService books) {
        if (book == null || (book.getStatus() != null && !book.getStatus().isBlank()
                && !"PUBLISHED".equalsIgnoreCase(book.getStatus().trim()))) {
            return new NotePreview(0, List.of());
        }
        try {
            byte[] source = store.previewSource(book, books);
            if (source == null || source.length == 0) {
                // The reader generates a two-page introduction for missing files.
                return new NotePreview(2, List.of());
            }
            if (source.length >= 2 && source[0] == 'P' && source[1] == 'K') {
                var pages = EpubPreview.textPages(source, TRIAL_PAGE_LIMIT);
                if (pages.isEmpty()) return new NotePreview(2, List.of());
                return new NotePreview(pages.size(), pages.stream().map(NotePreview::normalize).toList());
            }
            try (var pdf = Loader.loadPDF(source)) {
                return new NotePreview(Math.min(TRIAL_PAGE_LIMIT, pdf.getNumberOfPages()), List.of());
            }
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Chưa xác minh được bản đọc thử.", ex);
        }
    }

    private static String normalize(String value) {
        return Normalizer.normalize(value == null ? "" : value, Normalizer.Form.NFC)
                .replaceAll("(?U)\\s+", " ").strip();
    }

    int page(int original, String text) {
        if (original < 1 || original > TRIAL_PAGE_LIMIT) return 0;
        if (epubPages.isEmpty()) return original <= count ? original : 0;
        // EPUB chapter indices and Web locations do not identify a preview page.
        String quote = normalize(text);
        if (quote.isEmpty()) return 0;
        if (original <= count && epubPages.get(original - 1).contains(quote)) return original;
        int match = 0;
        for (int i = 0; i < epubPages.size(); i++) {
            if (!epubPages.get(i).contains(quote)) continue;
            if (match != 0) return 0;
            match = i + 1;
        }
        return match;
    }
}
