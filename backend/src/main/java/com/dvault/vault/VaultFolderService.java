package com.dvault.vault;

import com.dvault.user.UserAccountRepository;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class VaultFolderService {
    private static final int MAX_NAME_LENGTH = 120;

    private final VaultFolderRepository folders;
    private final VaultFileRepository files;
    private final UserAccountRepository users;

    public VaultFolderService(VaultFolderRepository folders, VaultFileRepository files,
                              UserAccountRepository users) {
        this.folders = folders;
        this.files = files;
        this.users = users;
    }

    public record FolderView(Long id, Long parentId, String name, Instant createdAt) {
        static FolderView from(VaultFolder folder) {
            return new FolderView(folder.getId(), folder.getParentId(), folder.getName(), folder.getCreatedAt());
        }
    }

    public record BreadcrumbItem(Long id, String name) {}

    public record FolderListing(FolderView current, List<BreadcrumbItem> breadcrumbs, List<FolderView> folders) {}

    public record FolderInput(String name, Long parentId, boolean moveToRoot) {}

    @Transactional
    public FolderView create(long ownerId, FolderInput input) {
        if (input == null) {
            throw VaultException.invalidInput("Folder payload is required");
        }
        String name = sanitizeFolderName(input.name());
        VaultFolder parent = input.parentId() == null ? null : requireOwned(ownerId, input.parentId());
        Long parentId = parent == null ? null : parent.getId();
        if (folders.existsByOwnerIdAndParentIdAndNameIgnoreCase(ownerId, parentId, name)) {
            throw VaultException.conflict("FOLDER_CONFLICT", "A folder with that name already exists here");
        }
        VaultFolder saved = folders.saveAndFlush(new VaultFolder(users.getReferenceById(ownerId), parent, name));
        return FolderView.from(saved);
    }

    @Transactional(readOnly = true)
    public FolderListing list(long ownerId, Long parentId) {
        FolderView current = null;
        List<BreadcrumbItem> breadcrumbs = List.of();
        if (parentId != null) {
            VaultFolder folder = requireOwned(ownerId, parentId);
            current = FolderView.from(folder);
            breadcrumbs = buildBreadcrumbs(folder);
        }
        List<FolderView> children = folders.findByOwnerIdAndParentIdOrderByNameAscIdAsc(ownerId, parentId)
                .stream().map(FolderView::from).toList();
        return new FolderListing(current, breadcrumbs, children);
    }

    @Transactional(readOnly = true)
    public FolderView get(long ownerId, long folderId) {
        return FolderView.from(requireOwned(ownerId, folderId));
    }

    @Transactional
    public FolderView update(long ownerId, long folderId, FolderInput input) {
        if (input == null) {
            throw VaultException.invalidInput("Folder update payload is required");
        }
        VaultFolder folder = requireOwned(ownerId, folderId);
        String nextName = input.name() != null ? sanitizeFolderName(input.name()) : folder.getName();
        VaultFolder nextParent = folder.getParent();

        if (input.moveToRoot()) {
            nextParent = null;
        } else if (input.parentId() != null) {
            if (input.parentId().equals(folderId)) {
                throw VaultException.conflict("FOLDER_CYCLE", "Cannot move a folder into itself");
            }
            VaultFolder candidate = requireOwned(ownerId, input.parentId());
            if (isDescendant(folderId, candidate)) {
                throw VaultException.conflict("FOLDER_CYCLE", "Cannot move a folder into its own descendant");
            }
            nextParent = candidate;
        }

        Long nextParentId = nextParent == null ? null : nextParent.getId();
        boolean nameChanged = !nextName.equalsIgnoreCase(folder.getName());
        boolean parentChanged = !Objects.equals(nextParentId, folder.getParentId());
        if ((nameChanged || parentChanged)
                && folders.existsByOwnerIdAndParentIdAndNameIgnoreCase(ownerId, nextParentId, nextName)) {
            throw VaultException.conflict("FOLDER_CONFLICT", "A folder with that name already exists here");
        }

        folder.rename(nextName);
        folder.moveTo(nextParent);
        return FolderView.from(folders.saveAndFlush(folder));
    }

    @Transactional
    public void delete(long ownerId, long folderId) {
        VaultFolder folder = requireOwned(ownerId, folderId);
        if (folders.existsByParentId(folderId) || files.existsByFolderId(folderId)) {
            throw VaultException.conflict("FOLDER_NOT_EMPTY", "Folder must be empty before deletion");
        }
        folders.delete(folder);
        folders.flush();
    }

    private VaultFolder requireOwned(long ownerId, long folderId) {
        return folders.findByIdAndOwnerId(folderId, ownerId)
                .orElseThrow(() -> VaultException.notFound("Folder not found"));
    }

    private boolean isDescendant(long ancestorId, VaultFolder candidate) {
        Set<Long> visited = new HashSet<>();
        VaultFolder cursor = candidate;
        while (cursor != null) {
            if (cursor.getId().equals(ancestorId)) {
                return true;
            }
            if (!visited.add(cursor.getId())) {
                break;
            }
            cursor = cursor.getParent();
        }
        return false;
    }

    private List<BreadcrumbItem> buildBreadcrumbs(VaultFolder leaf) {
        LinkedList<BreadcrumbItem> trail = new LinkedList<>();
        Set<Long> visited = new HashSet<>();
        VaultFolder cursor = leaf;
        while (cursor != null && visited.add(cursor.getId())) {
            trail.addFirst(new BreadcrumbItem(cursor.getId(), cursor.getName()));
            cursor = cursor.getParent();
        }
        return List.copyOf(trail);
    }

    private static String sanitizeFolderName(String rawName) {
        String safe = FilenameSanitizer.sanitize(rawName);
        if (safe.length() > MAX_NAME_LENGTH) {
            throw VaultException.invalidInput("Folder name must not exceed 120 characters");
        }
        return safe;
    }
}
