package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.model.Book;
import org.springframework.stereotype.Component;
import java.io.*;
import java.util.*;

@Component
public class CoverageCatalog {
    public record Basis(String version, int total) {}
    public record Descriptor(Basis basis, String documentVersion) {}
    @org.springframework.beans.factory.annotation.Autowired
    private BookContentStore content = new BookContentStore();
    private final Map<String, Descriptor> cache = Collections.synchronizedMap(new LinkedHashMap<>() {
        protected boolean removeEldestEntry(Map.Entry<String, Descriptor> entry) { return size() > 64; }
    });

    public Descriptor describe(Book book) {
        if (!content.isEpub(book)) return null;
        var resource = content.localResource(book);
        if (resource == null) return null;
        String version = content.version(book);
        Descriptor cached = cache.get(version);
        if (cached != null) return cached;
        try (var input = resource.getInputStream()) {
            var parsed = EpubCoverageParser.parse(input);
            if (parsed == null) return null;
            var result = new Descriptor(new Basis(version,parsed.total()),parsed.documentVersion());
            cache.put(version,result);
            return result;
        } catch (IOException | IllegalArgumentException ex) {
            return null;
        }
    }
    public Basis forBook(Book book) {
        Descriptor descriptor = describe(book);
        return descriptor == null ? null : descriptor.basis();
    }
}
