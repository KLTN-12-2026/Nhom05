package com.example.demochatbot.service.ai;

import com.example.demochatbot.repository.BookRepository;
import org.springframework.data.domain.PageRequest;

import java.text.Normalizer;
import java.util.Optional;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** Only intercept explicit catalog requests. Recommendations and reviews still use the model first. */
final class MascotBookLookup {
    private static final Pattern SEARCH = Pattern.compile(
            "^(?:(?:cho|giup) (?:minh|toi) )?(?:tim|tra cuu|tim kiem|xem|liet ke|danh sach|co) "
            + "(?:(?:giup (?:minh|toi)|cac|nhung) )?");
    private static final Pattern ADVICE = Pattern.compile(
            "^(?:goi y|tu van|gioi thieu|tom tat(?: noi dung)?|nhan xet|danh gia) "
            + "(?:(?:cho (?:minh|toi)|cac|nhung|mot so) )?");
    private static final Pattern FIELD = Pattern.compile(
            "^(?:(?:cuon |quyen )?sach |tac pham |truyen )?"
            + "(?:(?<author>(?:cua |theo )?(?:tac gia|nha van) |cua )"
            + "|(?<category>(?:thuoc |theo )?(?:the loai|danh muc|chu de) )"
            + "|(?<title>(?:co )?ten (?:la )?))?");
    private static final Pattern OTHER_INTENT = Pattern.compile(
            "\\b(?:va (?:cho|giup|tim|goi|tom|so|phan|danh|kiem|huong)|so sanh|tom tat|phan tich|"
            + "danh gia|gia thue|duoi \\d+|tren \\d+|khoai|sap het han|cua toi|cua minh|"
            + "dang thue|phu hop|nen doc|giup toi chon|nao|bao nhieu|tuong tu|cung tac gia)\\b");

    private MascotBookLookup() {}

    static Optional<String> search(BookRepository books, String question, boolean fallback) {
        // Match a folded prefix but query the original spelling, including punctuation in names.
        String raw = Normalizer.normalize(question, Normalizer.Form.NFC).strip()
                .replaceAll("[\\s\\p{Z}]+", " ").replaceFirst("[?!.]+$", "");
        String folded = Normalizer.normalize(raw.toLowerCase(java.util.Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").replace('đ', 'd');
        if (folded.length() != raw.length() || folded.length() > 200) return Optional.empty();
        var prefix = (fallback ? ADVICE : SEARCH).matcher(folded);
        boolean explicit = prefix.find();
        if (fallback && !explicit) return Optional.empty();
        int start = explicit ? prefix.end() : 0;
        var selector = FIELD.matcher(folded).region(start, folded.length());
        if (!selector.lookingAt() || selector.end() == start) return Optional.empty();
        String field = selector.group("author") != null ? "AUTHOR"
                : selector.group("category") != null ? "CATEGORY"
                : selector.group("title") != null ? "TITLE" : "ALL";
        if (!explicit && field.equals("ALL")) return Optional.empty();
        String tail = folded.substring(selector.end());
        if (tail.matches("(?:toi|minh|ban|no|nay|do|ay|gi|hay|moi|khong)(?: .*|$)")
                || OTHER_INTENT.matcher(tail).find() || tail.contains("?")) return Optional.empty();
        int end = selector.end() + tail.replaceFirst(" (?:giup (?:toi|minh)|khong|nhe|nha|di)$", "").length();
        String keyword = raw.substring(selector.end(), end).replaceAll("^[\"“‘']+|[\"”’']+$", "").strip();
        if (keyword.isBlank() || keyword.length() > 120 || keyword.matches("[^\\p{L}\\p{N}]+")) return Optional.empty();

        var matches = books.lookupPublishedForChat(field, keyword, PageRequest.of(0, 5));
        if (matches.isEmpty()) {
            return fallback ? Optional.empty()
                    : Optional.of("Mình chưa tìm thấy sách phù hợp với “" + keyword + "”. Bạn thử từ khóa khác nhé!");
        }
        String list = matches.stream().map(book -> "- " + book.getBookName()
                + (book.getAuthor() == null || book.getAuthor().isBlank() ? "" : " — " + book.getAuthor()))
                .collect(Collectors.joining("\n"));
        return Optional.of((fallback ? "AI đang gián đoạn. Mình tìm được các sách liên quan đến “"
                : "📚 Kết quả cho “") + keyword + "” trong HALM BOOK\n" + list);
    }
}
