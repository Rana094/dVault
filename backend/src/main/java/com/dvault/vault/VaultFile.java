package com.dvault.vault;

import com.dvault.user.UserAccount;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "files")
public class VaultFile {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "owner_id", nullable = false, updatable = false)
    private UserAccount owner;

    @Column(name = "folder_id")
    private Long folderId;

    @Column(name = "object_key", nullable = false, unique = true, updatable = false, length = 255)
    private String objectKey;

    @Column(name = "original_name", nullable = false, length = 255)
    private String originalName;

    @Column(name = "content_type", nullable = false, length = 255)
    private String contentType;

    @Column(name = "size_bytes", nullable = false, updatable = false)
    private long sizeBytes;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected VaultFile() {}

    public VaultFile(UserAccount owner, Long folderId, String objectKey,
                     String originalName, String contentType, long sizeBytes) {
        this.owner = owner;
        this.folderId = folderId;
        this.objectKey = objectKey;
        this.originalName = originalName;
        this.contentType = contentType;
        this.sizeBytes = sizeBytes;
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public UserAccount getOwner() { return owner; }
    public Long getFolderId() { return folderId; }
    public String getObjectKey() { return objectKey; }
    public String getOriginalName() { return originalName; }
    public String getContentType() { return contentType; }
    public long getSizeBytes() { return sizeBytes; }
    public Instant getCreatedAt() { return createdAt; }

    public void rename(String originalName) { this.originalName = originalName; }
    public void moveTo(Long folderId) { this.folderId = folderId; }
}
