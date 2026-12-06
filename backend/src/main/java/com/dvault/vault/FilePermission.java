package com.dvault.vault;

import com.dvault.user.UserAccount;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "file_permissions")
public class FilePermission {
    public enum Permission { READ }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "file_id", nullable = false, updatable = false)
    private VaultFile file;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "grantee_id", nullable = false, updatable = false)
    private UserAccount grantee;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16, updatable = false)
    private Permission permission = Permission.READ;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected FilePermission() {}

    public FilePermission(VaultFile file, UserAccount grantee, Permission permission) {
        this.file = file;
        this.grantee = grantee;
        this.permission = permission;
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public VaultFile getFile() { return file; }
    public UserAccount getGrantee() { return grantee; }
    public Permission getPermission() { return permission; }
    public Instant getCreatedAt() { return createdAt; }
}
