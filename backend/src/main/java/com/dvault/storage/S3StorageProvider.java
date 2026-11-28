package com.dvault.storage;

import java.io.InputStream;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;

public class S3StorageProvider implements StorageProvider {
    private final S3Client s3Client;
    private final String bucket;
    private final long maxFileSizeBytes;

    public S3StorageProvider(S3Client s3Client, String bucket, long maxFileSizeBytes) {
        if (s3Client == null || bucket == null || bucket.isBlank() || maxFileSizeBytes <= 0) {
            throw StorageException.invalidInput("S3 client, non-blank bucket, and positive max size are required");
        }
        this.s3Client = s3Client;
        this.bucket = bucket.trim();
        this.maxFileSizeBytes = maxFileSizeBytes;
    }

    @Override
    public String generateObjectKey(long ownerId) {
        return StorageKeys.generateObjectKey(ownerId);
    }

    @Override
    public StoredObject put(String objectKey, InputStream data, long sizeBytes, String contentType) {
        StorageKeys.validateUploadArgs(objectKey, data, sizeBytes, maxFileSizeBytes);
        String normalizedType = StorageKeys.normalizeContentType(contentType);
        BoundedCountingInputStream countingStream = new BoundedCountingInputStream(data, maxFileSizeBytes);
        PutObjectRequest request = PutObjectRequest.builder()
                .bucket(bucket)
                .key(objectKey)
                .contentType(normalizedType)
                .contentLength(sizeBytes)
                .build();
        try {
            s3Client.putObject(request, RequestBody.fromInputStream(countingStream, sizeBytes));
        } catch (StorageException ex) {
            cleanupBestEffort(objectKey);
            throw ex;
        } catch (SdkException ex) {
            cleanupBestEffort(objectKey);
            throw StorageException.ioFailure("Failed to upload object to S3 storage", ex);
        }
        if (countingStream.getBytesRead() != sizeBytes) {
            cleanupBestEffort(objectKey);
            throw StorageException.invalidInput("Declared size does not match stream length");
        }
        return new StoredObject(objectKey, sizeBytes);
    }

    @Override
    public InputStream get(String objectKey) {
        String validKey = StorageKeys.validateObjectKey(objectKey);
        try {
            return s3Client.getObject(GetObjectRequest.builder().bucket(bucket).key(validKey).build());
        } catch (NoSuchKeyException ex) {
            throw StorageException.notFound("Object not found: " + validKey);
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) {
                throw StorageException.notFound("Object not found: " + validKey);
            }
            throw StorageException.ioFailure("Failed to download object from S3 storage", ex);
        } catch (SdkException ex) {
            throw StorageException.ioFailure("Failed to download object from S3 storage", ex);
        }
    }

    @Override
    public void delete(String objectKey) {
        String validKey = StorageKeys.validateObjectKey(objectKey);
        try {
            s3Client.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(validKey).build());
        } catch (SdkException ex) {
            throw StorageException.ioFailure("Failed to delete object from S3 storage", ex);
        }
    }

    @Override
    public boolean exists(String objectKey) {
        String validKey = StorageKeys.validateObjectKey(objectKey);
        try {
            s3Client.headObject(HeadObjectRequest.builder().bucket(bucket).key(validKey).build());
            return true;
        } catch (NoSuchKeyException ex) {
            return false;
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) {
                return false;
            }
            throw StorageException.ioFailure("Failed to check object existence in S3 storage", ex);
        } catch (SdkException ex) {
            throw StorageException.ioFailure("Failed to check object existence in S3 storage", ex);
        }
    }

    private void cleanupBestEffort(String objectKey) {
        try {
            s3Client.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(objectKey).build());
        } catch (SdkException ignored) {}
    }
}
