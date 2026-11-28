package com.dvault.storage;

import java.io.InputStream;

/**
 * Adapter contract for durable object storage (local volume or private S3-compatible bucket).
 */
public interface StorageProvider {
    String generateObjectKey(long ownerId);

    StoredObject put(String objectKey, InputStream data, long sizeBytes, String contentType);

    InputStream get(String objectKey);

    void delete(String objectKey);

    boolean exists(String objectKey);
}
