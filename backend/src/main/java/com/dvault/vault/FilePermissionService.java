package com.dvault.vault;

import com.dvault.user.UserAccount;
import com.dvault.user.UserAccountRepository;
import com.dvault.vault.FilePermission.Permission;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class FilePermissionService {
    private static final int MAX_PAGE_SIZE = 100;

    private final FilePermissionRepository permissions;
    private final VaultFileRepository files;
    private final UserAccountRepository users;

    public FilePermissionService(FilePermissionRepository permissions, VaultFileRepository files,
                                 UserAccountRepository users) {
        this.permissions = permissions;
        this.files = files;
        this.users = users;
    }

    public record GrantRequest(String email) {}

    public record PermissionView(Long id, Long fileId, Long granteeId, String granteeEmail,
                                 String permission, Instant createdAt) {
        static PermissionView from(FilePermission p) {
            return new PermissionView(p.getId(), p.getFile().getId(), p.getGrantee().getId(),
                    p.getGrantee().getEmail(), p.getPermission().name(), p.getCreatedAt());
        }
    }

    public record SharedFileView(Long id, String originalName, String contentType, long sizeBytes,
                                 String ownerEmail, String permission, Instant sharedAt) {
        static SharedFileView from(FilePermission p) {
            VaultFile f = p.getFile();
            return new SharedFileView(f.getId(), f.getOriginalName(), f.getContentType(), f.getSizeBytes(),
                    f.getOwner().getEmail(), p.getPermission().name(), p.getCreatedAt());
        }
    }

    public record SharedFilePage(List<SharedFileView> content, int page, int size,
                                 long totalElements, int totalPages) {}

    @Transactional(readOnly = true)
    public boolean hasReadGrant(long fileId, long userId) {
        return permissions.existsByFileIdAndGranteeId(fileId, userId);
    }

    @Transactional(readOnly = true)
    public boolean hasReadAccess(long fileId, long userId) {
        return files.findByIdAndOwnerId(fileId, userId).isPresent()
                || permissions.existsByFileIdAndGranteeId(fileId, userId);
    }

    @Transactional
    public PermissionView grant(long ownerId, long fileId, String rawEmail) {
        VaultFile file = files.findByIdAndOwnerId(fileId, ownerId)
                .orElseThrow(() -> VaultException.notFound("File not found"));
        if (rawEmail == null || rawEmail.isBlank()) {
            throw VaultException.invalidInput("Grantee email is required");
        }
        String normalized = rawEmail.trim().toLowerCase(Locale.ROOT);
        UserAccount grantee = users.findByEmail(normalized)
                .orElseThrow(() -> VaultException.notFound("User not found"));
        if (grantee.getId().equals(ownerId)) {
            throw VaultException.invalidInput("Cannot grant file permission to yourself");
        }
        if (permissions.existsByFileIdAndGranteeId(fileId, grantee.getId())) {
            throw VaultException.conflict("PERMISSION_CONFLICT", "User already has permission for this file");
        }
        FilePermission saved = permissions.saveAndFlush(new FilePermission(file, grantee, Permission.READ));
        return PermissionView.from(saved);
    }

    @Transactional(readOnly = true)
    public List<PermissionView> listForFile(long ownerId, long fileId) {
        files.findByIdAndOwnerId(fileId, ownerId)
                .orElseThrow(() -> VaultException.notFound("File not found"));
        return permissions.findByFileIdOrderByIdAsc(fileId).stream()
                .map(PermissionView::from)
                .toList();
    }

    @Transactional
    public void revoke(long ownerId, long fileId, long granteeId) {
        files.findByIdAndOwnerId(fileId, ownerId)
                .orElseThrow(() -> VaultException.notFound("File not found"));
        FilePermission grant = permissions.findByFileIdAndGranteeId(fileId, granteeId)
                .orElseThrow(() -> VaultException.notFound("Permission not found"));
        permissions.delete(grant);
        permissions.flush();
    }

    @Transactional(readOnly = true)
    public SharedFilePage listSharedWithMe(long granteeId, int page, int size) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        var result = permissions.findByGranteeIdOrderByIdDesc(granteeId, PageRequest.of(safePage, safeSize))
                .map(SharedFileView::from);
        return new SharedFilePage(result.getContent(), safePage, safeSize,
                result.getTotalElements(), result.getTotalPages());
    }
}
