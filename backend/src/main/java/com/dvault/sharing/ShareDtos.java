package com.dvault.sharing;

import com.dvault.shortener.ShortUrl;
import jakarta.validation.constraints.*;
import java.time.Instant;

public final class ShareDtos {
    private ShareDtos() {}

    public record Input(
            @NotNull @Positive Long fileId,
            @NotNull ShareLink.Policy policy,
            String password,
            @Future Instant expiresAt,
            @Positive Long maxDownloads,
            boolean codeEnabled,
            boolean revoked) {
        @Override public String toString() { return "ShareInput[redacted]"; }
    }

    public record View(
            Long id,
            Long fileId,
            String fileName,
            ShareLink.Policy policy,
            Instant expiresAt,
            Long maxDownloads,
            long downloadCount,
            Instant revokedAt,
            boolean codeEnabled,
            String shortAlias,
            Long shortUrlId) {
        static View from(ShareLink s, ShortUrl linkedUrl) {
            return new View(
                    s.id,
                    s.file.getId(),
                    s.file.getOriginalName(),
                    s.policy,
                    s.expiresAt,
                    s.maxDownloads,
                    s.downloadCount,
                    s.revokedAt,
                    s.codeHash != null,
                    linkedUrl != null ? linkedUrl.getAlias() : null,
                    linkedUrl != null ? linkedUrl.getId() : null);
        }
    }

    public record Created(View share, String token, String code) {
        @Override public String toString() { return "CreatedShare[redacted]"; }
    }

    public record Credentials(
            Long shareId,
            String token,
            String code,
            String shortAlias,
            Long shortUrlId) {
        @Override public String toString() { return "ShareCredentials[redacted]"; }
    }
}
