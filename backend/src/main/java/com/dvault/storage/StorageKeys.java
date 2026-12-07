package com.dvault.storage;

import java.io.InputStream;
import java.util.UUID;
import java.util.regex.Pattern;

public final class StorageKeys {
    private static final Pattern SAFE_OBJECT_KEY = Pattern.compile("^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,254}$");

    private StorageKeys() {}

    public static String generateObjectKey(long ownerId) {
        if (ownerId <= 0) {
            throw StorageException.invalidInput("Owner ID must be positive");
        }
        return "vault/" + ownerId + "/" + UUID.randomUUID();
    }

    public static String generateGuestObjectKey() {
        return "vault/guest/" + UUID.randomUUID();
    }

    public static String validateObjectKey(String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            throw StorageException.invalidInput("Object key must not be blank");
        }
        String trimmed = objectKey.trim();
        if (!trimmed.equals(objectKey) || trimmed.startsWith("/") || trimmed.endsWith("/")
                || trimmed.contains("\\") || trimmed.contains("//") || hasControlChars(trimmed)) {
            throw StorageException.invalidInput("Object key contains invalid characters or path separators");
        }
        for (String segment : trimmed.split("/")) {
            if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) {
                throw StorageException.invalidInput("Object key must not contain relative path segments");
            }
        }
        if (!SAFE_OBJECT_KEY.matcher(trimmed).matches()) {
            throw StorageException.invalidInput("Object key format is invalid");
        }
        return trimmed;
    }

    public static void validateUploadArgs(String objectKey, InputStream data, long sizeBytes, long maxFileSizeBytes) {
        validateObjectKey(objectKey);
        if (data == null) {
            throw StorageException.invalidInput("Upload stream must not be null");
        }
        if (sizeBytes < 0) {
            throw StorageException.invalidInput("Upload size must not be negative");
        }
        if (sizeBytes > maxFileSizeBytes) {
            throw StorageException.payloadTooLarge("File size exceeds maximum allowed " + maxFileSizeBytes + " bytes");
        }
    }

    public static String normalizeContentType(String contentType) {
        if (contentType == null || contentType.isBlank()) {
            return "application/octet-stream";
        }
        String trimmed = contentType.trim();
        if (hasControlChars(trimmed)) {
            throw StorageException.invalidInput("Content type contains invalid control characters");
        }
        return trimmed;
    }

    private static boolean hasControlChars(String value) {
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c < 0x20 || c == 0x7F) {
                return true;
            }
        }
        return false;
    }
}
