package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.model.Book;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;

@Component
public class CoverageCatalog {
    public record Basis(String version, int total) {}
    private final Map<String, Basis> books = new HashMap<>();

    public CoverageCatalog() throws IOException, NoSuchAlgorithmException {
        try (var stream = new ClassPathResource("coverage-catalog-v1.tsv").getInputStream();
             var reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            for (String line; (line = reader.readLine()) != null;) {
                String[] fields = line.split("\\t");
                var epub = new ClassPathResource("catalog-books/" + fields[0] + ".epub");
                if (!epub.exists()) continue;
                var digest = MessageDigest.getInstance("SHA-256");
                try (var input = new DigestInputStream(epub.getInputStream(), digest)) {
                    input.transferTo(OutputStream.nullOutputStream());
                }
                if (HexFormat.of().formatHex(digest.digest()).equals(fields[3]))
                    books.put(fields[0], new Basis(fields[1], Integer.parseInt(fields[2])));
            }
        }
    }

    public Basis forBook(Book book) {
        String id = book.getBook_id();
        return ("/api/books/" + id + "/content").equals(book.getPdf_url()) ? books.get(id) : null;
    }
}
