package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.model.Book;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

class EpubContentTests {
    @Test void serverAndNativeParserAgreeOnEveryPackagedEpub() throws Exception {
        var catalog=new CoverageCatalog();
        try(var input=new ClassPathResource("coverage-catalog-v1.tsv").getInputStream()) {
            for(String line:new String(input.readAllBytes(),StandardCharsets.UTF_8).lines().toList()) {
                String[] values=line.split("\t");
                Book book=new Book(); book.setBook_id(values[0]); book.setFileFormat("EPUB");
                book.setPdf_url("/api/books/"+values[0]+"/content");
                var descriptor=catalog.describe(book);
                assertNotNull(descriptor,values[0]);
                assertEquals(values[1],descriptor.documentVersion(),values[0]);
                assertEquals(Integer.parseInt(values[2]),descriptor.basis().total(),values[0]);
                assertEquals(48,descriptor.basis().version().length());
            }
        }
    }
    @Test void uploadedEpubUsesItsActualFileAndReplacementInvalidatesVersion() throws Exception {
        Path directory=Path.of("uploads","pdfs"); Files.createDirectories(directory);
        Path file=Files.createTempFile(directory,"coverage-", ".epub");
        try {
            Book book=new Book(); book.setBook_id("new-upload"); book.setFileFormat("EPUB");
            book.setPdfPublicId("local:pdfs/"+file.getFileName());
            try(var input=new ClassPathResource("catalog-books/PS005.epub").getInputStream()) {
                Files.copy(input,file,StandardCopyOption.REPLACE_EXISTING);
            }
            var catalog=new CoverageCatalog();
            var first=catalog.forBook(book); assertNotNull(first);
            try(var input=new ClassPathResource("catalog-books/PS006.epub").getInputStream()) {
                Files.copy(input,file,StandardCopyOption.REPLACE_EXISTING);
            }
            var replaced=catalog.forBook(book); assertNotNull(replaced);
            assertNotEquals(first.version(),replaced.version());
            book.setPdfPublicId("local:../outside.epub");
            assertNull(new BookContentStore().localResource(book));
        } finally { Files.deleteIfExists(file); }
    }
}
