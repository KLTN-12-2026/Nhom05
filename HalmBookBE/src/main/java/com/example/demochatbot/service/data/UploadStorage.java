package com.example.demochatbot.service.data;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.nio.file.Files;
import java.nio.file.Path;

/** Keep /uploads/... URLs and local: IDs independent of the disk mount. */
@Component
public class UploadStorage {
    private final Path root;
    private final boolean custom;

    public UploadStorage(@Value("${halm.uploads.dir:}") String configured) {
        custom = configured != null && !configured.isBlank();
        Path directory = custom ? Path.of(configured) : Path.of("uploads");
        if (custom && (!directory.isAbsolute() || !Files.isDirectory(directory)
                || !Files.isReadable(directory) || !Files.isWritable(directory))) {
            throw new IllegalStateException("HALM_UPLOADS_DIR must be an existing, writable absolute directory.");
        }
        root = directory.toAbsolutePath().normalize();
    }

    public static UploadStorage local() { return new UploadStorage(""); }
    public boolean custom() { return custom; }
    public Path root() { return root; }

    public Path resolve(String relative) {
        Path file = root.resolve(relative).normalize();
        if (!file.startsWith(root) || file.equals(root) || Path.of(relative).isAbsolute()) {
            throw new IllegalArgumentException("Invalid upload path");
        }
        return file;
    }

    public Path find(String relative) {
        Path file = resolve(relative);
        if (!custom && !Files.isRegularFile(file)) {
            Path legacy = Path.of("HalmBookBE", "uploads").toAbsolutePath().normalize();
            Path alternate = legacy.resolve(relative).normalize();
            if (alternate.startsWith(legacy) && Files.isRegularFile(alternate)) return alternate;
        }
        return file;
    }
}
