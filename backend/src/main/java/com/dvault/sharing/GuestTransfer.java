package com.dvault.sharing;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "guest_transfers")
public class GuestTransfer {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "token_hash", nullable = false, unique = true, length = 64)
    private String tokenHash;

    @Column(name = "object_key", nullable = false, unique = true, length = 255)
    private String objectKey;

    @Column(name = "original_name", nullable = false, length = 255)
    private String originalName;

    @Column(name = "content_type", nullable = false, length = 255)
    private String contentType;

    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;

    @Column(name = "download_count", nullable = false)
    private long downloadCount;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected GuestTransfer() {}

    public GuestTransfer(
            String tokenHash,
            String objectKey,
            String originalName,
            String contentType,
            long sizeBytes,
            Instant expiresAt,
            Instant createdAt) {
        this.tokenHash = tokenHash;
        this.objectKey = objectKey;
        this.originalName = originalName;
        this.contentType = contentType;
        this.sizeBytes = sizeBytes;
        this.downloadCount = 0;
        this.expiresAt = expiresAt;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public String getTokenHash() { return tokenHash; }
    public String getObjectKey() { return objectKey; }
    public String getOriginalName() { return originalName; }
    public String getContentType() { return contentType; }
    public long getSizeBytes() { return sizeBytes; }
    public long getDownloadCount() { return downloadCount; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getCreatedAt() { return createdAt; }

    public void incrementDownloadCount() {
        this.downloadCount++;
    }
}
