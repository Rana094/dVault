package com.dvault.vault;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.dvault.user.UserAccount;
import com.dvault.user.UserAccountRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class VaultFolderServiceTest {
    @Mock VaultFolderRepository folders;
    @Mock VaultFileRepository files;
    @Mock UserAccountRepository users;
    VaultFolderService service;

    @BeforeEach
    void setUp() {
        service = new VaultFolderService(folders, files, users);
    }

    private VaultFolder folder(long id, VaultFolder parent, String name) {
        var f = new VaultFolder(mock(UserAccount.class), parent, name);
        ReflectionTestUtils.setField(f, "id", id);
        return f;
    }

    @Test
    void preventsCyclesAndNonemptyDeletion() {
        VaultFolder root = folder(1L, null, "Root");
        VaultFolder child = folder(2L, root, "Child");
        VaultFolder grand = folder(3L, child, "Grand");

        when(folders.findByIdAndOwnerId(1L, 10L)).thenReturn(Optional.of(root));
        when(folders.findByIdAndOwnerId(3L, 10L)).thenReturn(Optional.of(grand));

        var selfCycle = assertThrows(VaultException.class,
                () -> service.update(10L, 1L, new VaultFolderService.FolderInput(null, 1L, false)));
        assertEquals(HttpStatus.CONFLICT, selfCycle.status);
        assertEquals("FOLDER_CYCLE", selfCycle.code);

        var descendantCycle = assertThrows(VaultException.class,
                () -> service.update(10L, 1L, new VaultFolderService.FolderInput(null, 3L, false)));
        assertEquals(HttpStatus.CONFLICT, descendantCycle.status);
        assertEquals("FOLDER_CYCLE", descendantCycle.code);

        when(folders.existsByParentId(1L)).thenReturn(true);
        var hasSubfolder = assertThrows(VaultException.class, () -> service.delete(10L, 1L));
        assertEquals(HttpStatus.CONFLICT, hasSubfolder.status);
        assertEquals("FOLDER_NOT_EMPTY", hasSubfolder.code);

        when(folders.existsByParentId(1L)).thenReturn(false);
        when(files.existsByFolderId(1L)).thenReturn(true);
        var hasFile = assertThrows(VaultException.class, () -> service.delete(10L, 1L));
        assertEquals(HttpStatus.CONFLICT, hasFile.status);

        when(files.existsByFolderId(1L)).thenReturn(false);
        service.delete(10L, 1L);
        verify(folders).delete(root);
        verify(folders).flush();
    }

    @Test
    void enforcesOwnershipSiblingUniquenessAndBreadcrumbs() {
        VaultFolder root = folder(1L, null, "Projects");
        VaultFolder child = folder(2L, root, "2026");

        when(folders.findByIdAndOwnerId(1L, 99L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class,
                () -> service.create(99L, new VaultFolderService.FolderInput("Sub", 1L, false))).status);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class,
                () -> service.get(99L, 1L)).status);

        when(folders.existsByOwnerIdAndParentIdAndNameIgnoreCase(10L, null, "Projects")).thenReturn(true);
        assertEquals(HttpStatus.CONFLICT, assertThrows(VaultException.class,
                () -> service.create(10L, new VaultFolderService.FolderInput("Projects", null, false))).status);

        when(folders.findByIdAndOwnerId(2L, 10L)).thenReturn(Optional.of(child));
        when(folders.findByOwnerIdAndParentIdOrderByNameAscIdAsc(10L, 2L)).thenReturn(List.of());
        var listing = service.list(10L, 2L);
        assertEquals(2, listing.breadcrumbs().size());
        assertEquals("Projects", listing.breadcrumbs().get(0).name());
        assertEquals("2026", listing.breadcrumbs().get(1).name());
    }
}
