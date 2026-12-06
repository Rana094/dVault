package com.dvault.vault;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.dvault.storage.StorageProperties;
import com.dvault.storage.StorageProvider;
import com.dvault.storage.StoredObject;
import com.dvault.user.UserAccount;
import com.dvault.user.UserAccountRepository;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;

@ExtendWith(MockitoExtension.class)
class VaultFileServiceTest {
    @Mock VaultFileRepository files;
    @Mock VaultFolderRepository folders;
    @Mock FilePermissionRepository permissions;
    @Mock UserAccountRepository users;
    @Mock StorageProvider storage;
    StorageProperties properties;
    VaultFileService service;

    @BeforeEach
    void setUp() {
        properties = new StorageProperties();
        properties.setMaxFileSizeBytes(100L);
        properties.setUserQuotaBytes(150L);
        service = new VaultFileService(files, folders, permissions, users, storage, properties);
    }

    @Test
    void enforcesQuotaAndCompensatesStoredObjectWhenDbFails() {
        when(files.lockOwnerForQuota(10L)).thenReturn(10L);
        when(files.sumSizeBytesByOwnerId(10L)).thenReturn(120L);
        byte[] data = new byte[40];

        var quotaEx = assertThrows(VaultException.class, () ->
                service.upload(10L, null, "report.pdf", "application/pdf", 40L, new ByteArrayInputStream(data)));
        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, quotaEx.status);
        verify(storage, never()).put(any(), any(), anyLong(), any());

        when(files.sumSizeBytesByOwnerId(10L)).thenReturn(100L);
        when(storage.generateObjectKey(10L)).thenReturn("vault/10/abc");
        when(storage.put(eq("vault/10/abc"), any(), eq(40L), eq("application/pdf")))
                .thenReturn(new StoredObject("vault/10/abc", 40L));
        when(users.getReferenceById(10L)).thenReturn(mock(UserAccount.class));
        when(files.saveAndFlush(any())).thenThrow(new DataIntegrityViolationException("db error"));

        assertThrows(DataIntegrityViolationException.class, () ->
                service.upload(10L, null, "../../report.pdf", "application/pdf", 40L, new ByteArrayInputStream(data)));
        verify(storage).delete("vault/10/abc");
    }

    @Test
    void sanitizesFilenamesOnRenameAndDeletesMetadataBeforeObject() {
        var entity = new VaultFile(mock(UserAccount.class), null, "vault/10/k1", "old.txt", "text/plain", 12L);
        when(files.findByIdAndOwnerId(5L, 10L)).thenReturn(Optional.of(entity));
        when(folders.findByIdAndOwnerId(3L, 10L)).thenReturn(Optional.of(mock(VaultFolder.class)));
        when(files.saveAndFlush(entity)).thenReturn(entity);

        var updated = service.update(10L, 5L, new VaultDtos.FileUpdateInput("dir\\nested\\safe.txt", 3L, false));
        assertEquals("safe.txt", updated.originalName());
        assertEquals(3L, updated.folderId());

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(VaultException.class,
                () -> service.update(10L, 5L, new VaultDtos.FileUpdateInput("..", null, false))).status);

        service.delete(10L, 5L);
        verify(files).delete(entity);
        verify(files).flush();
        verify(storage).delete("vault/10/k1");
    }

    @Test
    void concealsNonOwnedFilesAndRejectsOversizedUpload() {
        when(files.findByIdAndOwnerId(9L, 99L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class, () -> service.get(99L, 9L)).status);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class, () -> service.openDownload(99L, 9L)).status);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class, () -> service.delete(99L, 9L)).status);

        byte[] oversized = "x".repeat(101).getBytes(StandardCharsets.UTF_8);
        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, assertThrows(VaultException.class, () ->
                service.upload(10L, null, "big.bin", "application/octet-stream", 101L, new ByteArrayInputStream(oversized))).status);
    }
}
