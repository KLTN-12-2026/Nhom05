package com.example.demochatbot.service.evaluate;

import org.springframework.web.util.HtmlUtils;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static java.nio.charset.StandardCharsets.UTF_8;

/** Reflowable EPUB has no fixed pages. Use the web reader's location size and
 * put each preview page in its own spine item so both clients see the same text. */
public record EpubPreview(byte[] bytes, int pageCount) {
    private static final int PAGE_SIZE = 1024;

    public static Optional<EpubPreview> create(byte[] source, int limit) throws IOException {
        List<String> pages = textPages(source, limit);
        if (pages.isEmpty()) return Optional.empty();
        return Optional.of(new EpubPreview(packagePages(pages), pages.size()));
    }

    public static List<String> textPages(byte[] source, int limit) throws IOException {
        var spine = EpubCoverageParser.readSpine(new ByteArrayInputStream(source));
        if (spine == null) return List.of();
        List<String> pages = new ArrayList<>();
        for (var item : spine) {
            if (pages.size() == limit) break;
            String body = item.body();
            if (body == null || item.name().matches("(?i)(.*/)?(nav|toc)\\.x?html?")) continue;
            String text = EpubCoverageParser.plain(body).strip();
            int start = 0;
            while (start < text.length() && pages.size() < limit) {
                int end = Math.min(start + PAGE_SIZE, text.length());
                if (end < text.length()) {
                    int split = end;
                    while (split > start && !Character.isWhitespace(text.charAt(split))) split--;
                    if (split > start + PAGE_SIZE / 2) end = split;
                    else if (Character.isLowSurrogate(text.charAt(end))) end--;
                }
                String page = text.substring(start, end).strip();
                if (!page.isEmpty()) pages.add(page);
                start = end;
                while (start < text.length() && Character.isWhitespace(text.charAt(start))) start++;
            }
        }
        return pages;
    }

    // Only package the selected text. Do not send hidden chapters, scripts or the full table of contents.
    private static byte[] packagePages(List<String> pages) throws IOException {
        var output = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(output)) {
            write(zip, "mimetype", "application/epub+zip");
            write(zip, "META-INF/container.xml", """
                    <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                      <rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles>
                    </container>""");
            var manifest = new StringBuilder();
            var spine = new StringBuilder();
            var links = new StringBuilder();
            for (int i = 0; i < pages.size(); i++) {
                String id = "p" + (i + 1), title = "Trang " + (i + 1);
                manifest.append("<item id=\"%s\" href=\"%s.xhtml\" media-type=\"application/xhtml+xml\"/>".formatted(id, id));
                spine.append("<itemref idref=\"%s\"/>".formatted(id));
                links.append("<li><a href=\"%s.xhtml\">%s</a></li>".formatted(id, title));
                StringBuilder body = new StringBuilder();
                pages.get(i).lines().map(String::strip).filter(line -> !line.isEmpty())
                        .forEach(line -> body.append("<p>").append(HtmlUtils.htmlEscape(line, "UTF-8")).append("</p>"));
                write(zip, id + ".xhtml", """
                        <html xmlns="http://www.w3.org/1999/xhtml"><head><title>%s</title></head><body>%s</body></html>"""
                        .formatted(title, body));
            }
            write(zip, "book.opf", """
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
                      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        <dc:identifier id="id">halm-preview</dc:identifier><dc:title>Đọc thử</dc:title><dc:language>vi</dc:language>
                        <meta property="dcterms:modified">%s</meta>
                      </metadata>
                      <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>%s</manifest>
                      <spine>%s</spine>
                    </package>""".formatted(Instant.now().truncatedTo(ChronoUnit.SECONDS), manifest, spine));
            write(zip, "nav.xhtml", """
                    <html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
                      <head><title>Mục lục</title></head><body><nav epub:type="toc"><ol>%s</ol></nav></body>
                    </html>""".formatted(links));
        }
        return output.toByteArray();
    }

    private static void write(ZipOutputStream zip, String name, String text) throws IOException {
        byte[] data = text.getBytes(UTF_8);
        var entry = new ZipEntry(name);
        if ("mimetype".equals(name)) {
            var crc = new CRC32();
            crc.update(data);
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(data.length);
            entry.setCrc(crc.getValue());
        }
        zip.putNextEntry(entry);
        zip.write(data);
        zip.closeEntry();
    }
}
