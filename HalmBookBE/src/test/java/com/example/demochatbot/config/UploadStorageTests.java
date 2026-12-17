package com.example.demochatbot.config;

import com.example.demochatbot.model.Book;
import com.example.demochatbot.service.data.CloudinaryService;
import com.example.demochatbot.service.data.UploadStorage;
import com.example.demochatbot.service.evaluate.BookContentStore;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import static org.junit.jupiter.api.Assertions.*;

class UploadStorageTests {
    @Test void mountKeepsUrlsAndNeverWritesToOtherLocations(@TempDir Path root) throws Exception {
        var uploads = new UploadStorage(root.toString());
        assertThrows(IllegalArgumentException.class, () -> uploads.resolve("../outside"));
        assertThrows(IllegalStateException.class, () -> new UploadStorage(root.resolve("missing").toString()));
        var writer = new CloudinaryService();
        ReflectionTestUtils.setField(writer, "uploads", uploads);
        var reader = new BookContentStore();
        ReflectionTestUtils.setField(reader, "uploads", uploads);
        var bytes = new byte[]{37, 80, 68, 70};
        var stored = writer.uploadFile(new MockMultipartFile("file", "sample.pdf", "application/pdf", bytes), true);
        assertTrue(stored.getSecureUrl().startsWith("/uploads/pdfs/"));
        var book = new Book();
        book.setPdf_url(stored.getSecureUrl());
        assertArrayEquals(bytes, reader.localResource(book).getContentAsByteArray());
        book.setPdfPublicId(stored.getPublicId());
        Path file = reader.localResource(book).getFile().toPath();
        assertTrue(file.startsWith(root));
        writer.deleteFile(stored.getPublicId(), true);
        assertFalse(Files.exists(file));
    }
}
