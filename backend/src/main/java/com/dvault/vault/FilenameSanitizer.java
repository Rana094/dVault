package com.dvault.vault;

import java.nio.charset.StandardCharsets;
import org.springframework.http.ContentDisposition;

public final class FilenameSanitizer {
    private static final int MAX_LENGTH = 255;

    private FilenameSanitizer() {}

    public static String sanitize(String rawFilename) {
        if (rawFilename == null) {
            throw VaultException.invalidInput("Filename must not be empty");
        }
        String name = rawFilename.replace('\\', '/');
        int lastSlash = name.lastIndexOf('/');
        if (lastSlash >= 0) {
            name = name.substring(lastSlash + 1);
        }
        name = name.trim();
        if (name.isEmpty() || ".".equals(name) || "..".equals(name)) {
            throw VaultException.invalidInput("Filename is invalid");
        }
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c < 0x20 || c == 0x7F) {
                throw VaultException.invalidInput("Filename contains invalid control characters");
            }
        }
        if (name.length() > MAX_LENGTH) {
            throw VaultException.invalidInput("Filename must not exceed 255 characters");
        }
        return name;
    }

    public static String attachmentHeader(String filename) {
        return ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8).build().toString();
    }
}
