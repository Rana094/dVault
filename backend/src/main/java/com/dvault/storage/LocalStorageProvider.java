package com.dvault.storage;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

public class LocalStorageProvider implements StorageProvider {
    private static final int BUFFER_SIZE = 8192;
    private final Path rootDir;
    private final long maxFileSizeBytes;

    public LocalStorageProvider(Path rootDir, long maxFileSizeBytes) {
        if (rootDir == null || maxFileSizeBytes <= 0) {
            throw StorageException.invalidInput("Local root directory and positive max size are required");
        }
        this.rootDir = rootDir.toAbsolutePath().normalize();
        this.maxFileSizeBytes = maxFileSizeBytes;
        try {
            Files.createDirectories(this.rootDir);
        } catch (IOException ex) {
            throw StorageException.ioFailure("Failed to initialize local storage directory", ex);
        }
    }

    @Override
    public String generateObjectKey(long ownerId) {
        return StorageKeys.generateObjectKey(ownerId);
    }

    @Override
    public StoredObject put(String objectKey, InputStream data, long sizeBytes, String contentType) {
        StorageKeys.validateUploadArgs(objectKey, data, sizeBytes, maxFileSizeBytes);
        StorageKeys.normalizeContentType(contentType);
        Path target = resolveSafePath(objectKey);
        Path tempFile = null;
        try {
            Path parent = target.getParent();
            Files.createDirectories(parent);
            tempFile = Files.createTempFile(parent, ".upload-", ".tmp");
            BoundedCountingInputStream countingStream = new BoundedCountingInputStream(data, maxFileSizeBytes);
            try (OutputStream out = Files.newOutputStream(tempFile)) {
                byte[] buffer = new byte[BUFFER_SIZE];
                int read;
                while ((read = countingStream.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
            }
            if (countingStream.getBytesRead() != sizeBytes) {
                throw StorageException.invalidInput("Declared size does not match stream length");
            }
            moveAtomically(tempFile, target);
            tempFile = null;
            return new StoredObject(objectKey, sizeBytes);
        } catch (StorageException ex) {
            throw ex;
        } catch (IOException ex) {
            throw StorageException.ioFailure("Failed to write object to local storage", ex);
        } finally {
            if (tempFile != null) {
                try { Files.deleteIfExists(tempFile); } catch (IOException ignored) {}
            }
        }
    }

    @Override
    public InputStream get(String objectKey) {
        Path target = resolveSafePath(objectKey);
        if (!Files.isRegularFile(target)) {
            throw StorageException.notFound("Object not found: " + objectKey);
        }
        try {
            return Files.newInputStream(target);
        } catch (IOException ex) {
            throw StorageException.ioFailure("Failed to read object from local storage", ex);
        }
    }

    @Override
    public void delete(String objectKey) {
        try {
            Files.deleteIfExists(resolveSafePath(objectKey));
        } catch (IOException ex) {
            throw StorageException.ioFailure("Failed to delete object from local storage", ex);
        }
    }

    @Override
    public boolean exists(String objectKey) {
        return Files.isRegularFile(resolveSafePath(objectKey));
    }

    private Path resolveSafePath(String objectKey) {
        Path resolved = rootDir.resolve(StorageKeys.validateObjectKey(objectKey)).normalize();
        if (!resolved.startsWith(rootDir) || resolved.equals(rootDir)) {
            throw StorageException.invalidInput("Resolved path escapes storage root");
        }
        return resolved;
    }

    private static void moveAtomically(Path source, Path target) throws IOException {
        try {
            Files.move(source, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException ex) {
            Files.move(source, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
