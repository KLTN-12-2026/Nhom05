package com.example.demochatbot.controller;

import com.example.demochatbot.model.Book;
import com.example.demochatbot.service.book.BookService;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TrialContentTests {
    private ResponseEntity<?> preview(byte[] bytes, String suffix) throws Exception {
        Path folder = Files.createDirectories(Path.of("uploads", "pdfs"));
        Path file = Files.createTempFile(folder, "preview-", suffix);
        try {
            Files.write(file, bytes);
            var book = new Book();
            book.setBook_id("test");
            book.setPdfPublicId("local:pdfs/" + file.getFileName());
            var service = mock(BookService.class);
            when(service.findBookById("test")).thenReturn(book);
            var controller = new HomeController();
            ReflectionTestUtils.setField(controller, "bookService", service);
            var response = controller.getBookTrialContent("test");
            assertEquals(200, response.getStatusCode().value(), () -> String.valueOf(response.getBody()));
            assertArrayEquals(bytes, Files.readAllBytes(file));
            return response;
        } finally {
            Files.deleteIfExists(file);
        }
    }

    @Test void pdfLimitsActualPagesAndRespectsShortBooks() throws Exception {
        for (int count : new int[]{1, 2, 3, 4, 100}) {
            try (var book = new PDDocument(); var out = new ByteArrayOutputStream()) {
                for (int i = 0; i < count; i++) book.addPage(new PDPage());
                book.save(out);
                var response = preview(out.toByteArray(), ".pdf");
                int limit = Math.min(3, count);
                assertEquals(String.valueOf(limit), response.getHeaders().getFirst("X-Trial-Pages"));
                assertEquals(String.valueOf(count), response.getHeaders().getFirst("X-Total-Pages"));
                try (var trial = Loader.loadPDF((byte[]) response.getBody())) {
                    assertEquals(limit, trial.getNumberOfPages());
                }
            }
        }
    }

    @Test void epubUsesReadingOrderAndStopsInsideLongChapter() throws Exception {
        var output = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(output)) {
            write(zip, "META-INF/container.xml", "<container><rootfile full-path=\"book.opf\"/></container>");
            write(zip, "book.opf", """
                    <package><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest>
                    <spine><itemref idref="a"/><itemref idref="b"/></spine></package>""");
            write(zip, "b.xhtml", "<html><body>HIDDEN_CHAPTER</body></html>");
            write(zip, "a.xhtml", "<html><body><p>Mở đầu &amp; sách</p><p>" + "A".repeat(4000)
                    + "HIDDEN_TAIL</p></body></html>");
        }
        var response = preview(output.toByteArray(), ".epub");
        assertEquals("3", response.getHeaders().getFirst("X-Trial-Pages"));
        Map<String, String> entries = new HashMap<>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream((byte[]) response.getBody()))) {
            for (ZipEntry e; (e = zip.getNextEntry()) != null; )
                entries.put(e.getName(), new String(zip.readAllBytes(), UTF_8));
        }
        assertEquals(3, entries.get("book.opf").split("<itemref ").length - 1);
        assertTrue(entries.get("p1.xhtml").contains("Mở đầu &amp; sách"));
        assertTrue(entries.get("p3.xhtml").contains("AAAA"));
        assertFalse(String.join("", entries.values()).contains("HIDDEN"));
    }

    @Test void shortEpubDoesNotInventExtraPagesAndImageOnlyUsesTheSummary() throws Exception {
        for (boolean imagesOnly : new boolean[]{false, true}) {
            var output = new ByteArrayOutputStream();
            try (var zip = new ZipOutputStream(output)) {
                write(zip, "META-INF/container.xml", "<container><rootfile full-path=\"book.opf\"/></container>");
                write(zip, "book.opf", """
                        <package><manifest><item id="a" href="a.xhtml"/></manifest>
                        <spine><itemref idref="a"/></spine></package>""");
                String content = imagesOnly ? "<img src=\"cover.png\"/>" : "<p>Một trang ngắn</p>";
                write(zip, "a.xhtml", "<html><body>" + content + "</body></html>");
            }
            var response = preview(output.toByteArray(), ".epub");
            assertEquals(imagesOnly ? "2" : "1", response.getHeaders().getFirst("X-Trial-Pages"));
            assertEquals(imagesOnly ? "application/pdf" : "application/epub+zip",
                    response.getHeaders().getContentType().toString());
        }
    }

    private void write(ZipOutputStream zip, String path, String text) throws Exception {
        zip.putNextEntry(new ZipEntry(path));
        zip.write(text.getBytes(UTF_8));
        zip.closeEntry();
    }
}
