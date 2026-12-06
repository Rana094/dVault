package com.dvault.vault;

import com.dvault.storage.StorageKeys;
import com.dvault.storage.StorageProperties;
import com.dvault.storage.StorageProvider;
import com.dvault.user.UserAccountRepository;
import com.dvault.vault.VaultDtos.FilePage;
import com.dvault.vault.VaultDtos.FileUpdateInput;
import com.dvault.vault.VaultDtos.FileView;
import java.io.InputStream;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class VaultFileService {
    private static final int MAX_PAGE_SIZE = 100;

    private final VaultFileRepository files;
    private final VaultFolderRepository folders;
    private final FilePermissionRepository permissions;
    private final UserAccountRepository users;
    private final StorageProvider storage;
    private final StorageProperties properties;

    public VaultFileService(VaultFileRepository files, VaultFolderRepository folders,
                            FilePermissionRepository permissions, UserAccountRepository users,
                            StorageProvider storage, StorageProperties properties) {
        this.files = files;
        this.folders = folders;
        this.permissions = permissions;
        this.users = users;
        this.storage = storage;
        this.properties = properties;
    }

    public record DownloadStream(FileView metadata, InputStream stream) {}

    @Transactional
    public FileView upload(long ownerId, Long folderId, String rawFilename,
                           String contentType, long sizeBytes, InputStream data) {
        if (folderId != null) {
            if (folderId <= 0) {
                throw VaultException.invalidInput("Folder ID must be positive");
            }
            folders.findByIdAndOwnerId(folderId, ownerId)
                    .orElseThrow(() -> VaultException.notFound("Folder not found"));
        }
        String safeName = FilenameSanitizer.sanitize(rawFilename);
        String safeType = StorageKeys.normalizeContentType(contentType);
        if (sizeBytes < 0) {
            throw VaultException.invalidInput("File size must not be negative");
        }
        if (sizeBytes > properties.getMaxFileSizeBytes()) {
            throw VaultException.quotaExceeded("File exceeds maximum upload size of " + properties.getMaxFileSizeBytes() + " bytes");
        }

        files.lockOwnerForQuota(ownerId);
        long usedBytes = files.sumSizeBytesByOwnerId(ownerId);
        if (usedBytes + sizeBytes > properties.getUserQuotaBytes()) {
            throw VaultException.quotaExceeded("Upload exceeds user storage quota of " + properties.getUserQuotaBytes() + " bytes");
        }

        String objectKey = storage.generateObjectKey(ownerId);
        var stored = storage.put(objectKey, data, sizeBytes, safeType);
        try {
            VaultFile saved = files.saveAndFlush(new VaultFile(
                    users.getReferenceById(ownerId), folderId, stored.objectKey(),
                    safeName, safeType, stored.sizeBytes()));
            return FileView.from(saved);
        } catch (RuntimeException ex) {
            cleanupStoredObject(stored.objectKey());
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public FilePage list(long ownerId, int page, int size) {
        return list(ownerId, null, false, page, size);
    }

    @Transactional(readOnly = true)
    public FilePage list(long ownerId, Long folderId, boolean rootOnly, int page, int size) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        var pageable = PageRequest.of(safePage, safeSize);
        var result = (folderId != null || rootOnly)
                ? files.findByOwnerIdAndFolderIdOrderByIdDesc(ownerId, folderId, pageable).map(FileView::from)
                : files.findByOwnerIdOrderByIdDesc(ownerId, pageable).map(FileView::from);
        if (folderId != null) {
            folders.findByIdAndOwnerId(folderId, ownerId)
                    .orElseThrow(() -> VaultException.notFound("Folder not found"));
        }
        long usedBytes = files.sumSizeBytesByOwnerId(ownerId);
        return new FilePage(result.getContent(), safePage, safeSize,
                result.getTotalElements(), result.getTotalPages(), usedBytes, properties.getUserQuotaBytes());
    }

    @Transactional(readOnly = true)
    public FileView get(long ownerId, long fileId) {
        return FileView.from(requireOwned(ownerId, fileId));
    }

    @Transactional(readOnly = true)
    public DownloadStream openDownload(long userId, long fileId) {
        VaultFile file = files.findByIdAndOwnerId(fileId, userId)
                .or(() -> permissions.findByFileIdAndGranteeId(fileId, userId).map(FilePermission::getFile))
                .orElseThrow(() -> VaultException.notFound("File not found"));
        return new DownloadStream(FileView.from(file), storage.get(file.getObjectKey()));
    }

    @Transactional
    public FileView update(long ownerId, long fileId, FileUpdateInput input) {
        if (input == null) {
            throw VaultException.invalidInput("Update payload is required");
        }
        VaultFile file = requireOwned(ownerId, fileId);
        if (input.originalName() != null) {
            file.rename(FilenameSanitizer.sanitize(input.originalName()));
        }
        if (input.clearFolder()) {
            file.moveTo(null);
        } else if (input.folderId() != null) {
            if (input.folderId() <= 0) {
                throw VaultException.invalidInput("Folder ID must be positive");
            }
            folders.findByIdAndOwnerId(input.folderId(), ownerId)
                    .orElseThrow(() -> VaultException.notFound("Folder not found"));
            file.moveTo(input.folderId());
        }
        return FileView.from(files.saveAndFlush(file));
    }

    @Transactional
    public void delete(long ownerId, long fileId) {
        VaultFile file = requireOwned(ownerId, fileId);
        String objectKey = file.getObjectKey();
        files.delete(file);
        files.flush();
        storage.delete(objectKey);
    }

    private VaultFile requireOwned(long ownerId, long fileId) {
        return files.findByIdAndOwnerId(fileId, ownerId)
                .orElseThrow(() -> VaultException.notFound("File not found"));
    }

    private void cleanupStoredObject(String objectKey) {
        try {
            storage.delete(objectKey);
        } catch (RuntimeException ignored) {
            // Best-effort compensation when DB metadata persistence fails
        }
    }
}
