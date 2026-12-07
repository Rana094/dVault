package com.dvault.shortener;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "guest_short_urls")
public class GuestShortUrl {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 32)
    private String alias;

    @Column(name = "target_url", nullable = false, length = 2048)
    private String targetUrl;

    @Column(name = "click_count", nullable = false)
    private long clickCount;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected GuestShortUrl() {}

    public GuestShortUrl(String alias, String targetUrl, Instant expiresAt, Instant createdAt) {
        this.alias = alias;
        this.targetUrl = targetUrl;
        this.clickCount = 0;
        this.expiresAt = expiresAt;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public String getAlias() { return alias; }
    public String getTargetUrl() { return targetUrl; }
    public long getClickCount() { return clickCount; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getCreatedAt() { return createdAt; }

    public void incrementClickCount() {
        this.clickCount++;
    }
}
