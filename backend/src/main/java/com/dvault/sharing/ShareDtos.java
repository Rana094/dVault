package com.dvault.sharing;
import jakarta.validation.constraints.*;
import java.time.Instant;
public final class ShareDtos {
    private ShareDtos() {}
    public record Input(@NotNull @Positive Long fileId, @NotNull ShareLink.Policy policy,
        String password, @Future Instant expiresAt, @Positive Long maxDownloads, boolean codeEnabled, boolean revoked) {
        @Override public String toString() { return "ShareInput[redacted]"; }
    }
    public record View(Long id,Long fileId,ShareLink.Policy policy,Instant expiresAt,Long maxDownloads,long downloadCount,Instant revokedAt,boolean codeEnabled) {
        static View from(ShareLink s) { return new View(s.id,s.file.getId(),s.policy,s.expiresAt,s.maxDownloads,s.downloadCount,s.revokedAt,s.codeHash!=null); }
    }
    public record Created(View share,String token,String code) {
        @Override public String toString() { return "CreatedShare[redacted]"; }
    }
}
