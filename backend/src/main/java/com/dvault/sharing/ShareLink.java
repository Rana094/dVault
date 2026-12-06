package com.dvault.sharing;

import com.dvault.vault.VaultFile;
import jakarta.persistence.*;
import java.time.Instant;

@Entity @Table(name="share_links")
public class ShareLink {
    public enum Policy { PUBLIC, PASSWORD, RESTRICTED }
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="file_id",nullable=false) VaultFile file;
    @Column(name="owner_id",nullable=false) Long ownerId;
    @Column(name="token_hash",nullable=false,unique=true,length=64) String tokenHash;
    @Column(name="code_hash",unique=true,length=64) String codeHash;
    @Column(name="encrypted_token") String encryptedToken;
    @Column(name="encrypted_code") String encryptedCode;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=16) Policy policy;
    @Column(name="password_hash",length=100) String passwordHash;
    @Column(name="expires_at") Instant expiresAt;
    @Column(name="max_downloads") Long maxDownloads;
    @Column(name="download_count",nullable=false) long downloadCount;
    @Column(name="revoked_at") Instant revokedAt;
    protected ShareLink() {}
}
