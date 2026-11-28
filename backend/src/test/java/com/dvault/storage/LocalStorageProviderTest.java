package com.dvault.storage;

import static org.junit.jupiter.api.Assertions.*;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;

class LocalStorageProviderTest {
    @TempDir Path tempDir;
    private LocalStorageProvider provider;

    @BeforeEach
    void setUp() {
        provider = new LocalStorageProvider(tempDir, 1024L);
    }

    @Test
    void generatesOwnerScopedKeysAndStreamsRoundTrip() throws IOException {
        String keyOne = provider.generateObjectKey(7L);
        String keyTwo = provider.generateObjectKey(7L);
        assertTrue(keyOne.startsWith("vault/7/"));
        assertNotEquals(keyOne, keyTwo);

        byte[] payload = "dVault streaming payload".getBytes(StandardCharsets.UTF_8);
        StoredObject stored = provider.put(keyOne, new ByteArrayInputStream(payload), payload.length, "text/plain");
        assertEquals(keyOne, stored.objectKey());
        assertEquals(payload.length, stored.sizeBytes());
        assertTrue(provider.exists(keyOne));

        try (InputStream downloaded = provider.get(keyOne)) {
            assertArrayEquals(payload, downloaded.readAllBytes());
        }

        provider.delete(keyOne);
        assertFalse(provider.exists(keyOne));
        provider.delete(keyOne);
    }

    @Test
    void rejectsInvalidKeysSizesAndMismatchedStreams() throws IOException {
        assertThrows(StorageException.class, () -> provider.generateObjectKey(0L));
        byte[] sample = "abc".getBytes(StandardCharsets.UTF_8);

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put("../escape", new ByteArrayInputStream(sample), 3L, "text/plain")).getStatus());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put("vault/1/../secret", new ByteArrayInputStream(sample), 3L, "text/plain")).getStatus());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put("vault\\1\\file", new ByteArrayInputStream(sample), 3L, "text/plain")).getStatus());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put("vault/1/null", null, 3L, "text/plain")).getStatus());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put("vault/1/neg", new ByteArrayInputStream(sample), -1L, "text/plain")).getStatus());
        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, assertThrows(StorageException.class,
                () -> provider.put("vault/1/big", new ByteArrayInputStream(new byte[1025]), 1025L, "application/octet-stream")).getStatus());

        String mismatchKey = provider.generateObjectKey(3L);
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put(mismatchKey, new ByteArrayInputStream(sample), 10L, "text/plain")).getStatus());
        assertFalse(provider.exists(mismatchKey));
        try (var files = Files.walk(tempDir)) {
            assertEquals(0L, files.filter(Files::isRegularFile).count());
        }

        assertEquals(HttpStatus.NOT_FOUND, assertThrows(StorageException.class,
                () -> provider.get("vault/1/missing")).getStatus());
    }
}
