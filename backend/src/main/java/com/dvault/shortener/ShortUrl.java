package com.dvault.shortener;

import com.dvault.user.UserAccount;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "short_urls")
public class ShortUrl {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "owner_id", nullable = false)
    private UserAccount owner;
    @Column(nullable = false, unique = true, length = 32)
    private String alias;
    @Column(name = "target_url", nullable = false, length = 2048)
    private String targetUrl;
    @Column(name = "expires_at")
    private Instant expiresAt;
    @Column(nullable = false)
    private boolean active;
    @Column(name = "share_id")
    private Long shareId;

    protected ShortUrl() {}

    public ShortUrl(UserAccount owner, String alias, String targetUrl, Instant expiresAt, boolean active) {
        this(owner, alias, targetUrl, expiresAt, active, null);
    }

    public ShortUrl(UserAccount owner, String alias, String targetUrl, Instant expiresAt, boolean active, Long shareId) {
        this.owner = owner;
        this.shareId = shareId;
        update(alias, targetUrl, expiresAt, active);
    }

    void update(String alias, String targetUrl, Instant expiresAt, boolean active) {
        this.alias = alias;
        this.targetUrl = targetUrl;
        this.expiresAt = expiresAt;
        this.active = active;
    }

    void linkShare(Long shareId) {
        this.shareId = shareId;
    }

    public Long getOwnerAccountId() { return owner.getId(); }
    public Long getId() { return id; }
    public String getAlias() { return alias; }
    public String getTargetUrl() { return targetUrl; }
    public Instant getExpiresAt() { return expiresAt; }
    public boolean isActive() { return active; }
    public Long getShareId() { return shareId; }
}
