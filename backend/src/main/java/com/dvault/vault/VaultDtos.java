package com.dvault.vault;

import java.time.Instant;
import java.util.List;

public final class VaultDtos {
    private VaultDtos() {}

    public record FileView(Long id, Long folderId, String originalName,
                           String contentType, long sizeBytes, Instant createdAt) {
        static FileView from(VaultFile file) {
            return new FileView(file.getId(), file.getFolderId(), file.getOriginalName(),
                    file.getContentType(), file.getSizeBytes(), file.getCreatedAt());
        }
    }

    public record FilePage(List<FileView> content, int page, int size,
                           long totalElements, int totalPages, long usedBytes, long quotaBytes) {}

    public record FileUpdateInput(String originalName, Long folderId, boolean clearFolder) {}
}
