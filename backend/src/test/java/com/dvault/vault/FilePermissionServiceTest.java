package com.dvault.vault;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.dvault.user.UserAccount;
import com.dvault.user.UserAccountRepository;
import com.dvault.vault.FilePermission.Permission;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class FilePermissionServiceTest {
    @Mock FilePermissionRepository permissions;
    @Mock VaultFileRepository files;
    @Mock UserAccountRepository users;
    FilePermissionService service;

    @BeforeEach
    void setUp() {
        service = new FilePermissionService(permissions, files, users);
    }

    private UserAccount account(long id, String email) {
        UserAccount user = mock(UserAccount.class);
        lenient().when(user.getId()).thenReturn(id);
        lenient().when(user.getEmail()).thenReturn(email);
        return user;
    }

    private VaultFile file(long id, UserAccount owner, String name) {
        VaultFile f = new VaultFile(owner, null, "vault/1/key", name, "text/plain", 42L);
        ReflectionTestUtils.setField(f, "id", id);
        return f;
    }

    @Test
    void grantsByNormalizedEmailAndRejectsSelfOrDuplicate() {
        UserAccount owner = account(1L, "owner@example.com");
        UserAccount grantee = account(2L, "grantee@example.com");
        VaultFile ownedFile = file(10L, owner, "spec.txt");

        when(files.findByIdAndOwnerId(10L, 1L)).thenReturn(Optional.of(ownedFile));
        when(users.findByEmail("owner@example.com")).thenReturn(Optional.of(owner));
        when(users.findByEmail("grantee@example.com")).thenReturn(Optional.of(grantee));

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(VaultException.class,
                () -> service.grant(1L, 10L, "owner@example.com")).status);

        when(permissions.existsByFileIdAndGranteeId(10L, 2L)).thenReturn(true);
        var conflict = assertThrows(VaultException.class,
                () -> service.grant(1L, 10L, " GRANTEE@EXAMPLE.COM "));
        assertEquals(HttpStatus.CONFLICT, conflict.status);

        when(permissions.existsByFileIdAndGranteeId(10L, 2L)).thenReturn(false);
        when(permissions.saveAndFlush(any())).thenAnswer(inv -> {
            FilePermission p = inv.getArgument(0);
            ReflectionTestUtils.setField(p, "id", 99L);
            return p;
        });

        var view = service.grant(1L, 10L, " GRANTEE@EXAMPLE.COM ");
        assertEquals(99L, view.id());
        assertEquals("grantee@example.com", view.granteeEmail());
        assertEquals("READ", view.permission());
    }

    @Test
    void enforcesOwnerOnlyManagementAndExposesReadContract() {
        when(files.findByIdAndOwnerId(10L, 2L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class,
                () -> service.grant(2L, 10L, "other@example.com")).status);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class,
                () -> service.listForFile(2L, 10L)).status);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(VaultException.class,
                () -> service.revoke(2L, 10L, 3L)).status);

        when(permissions.existsByFileIdAndGranteeId(10L, 2L)).thenReturn(true);
        assertTrue(service.hasReadGrant(10L, 2L));
        assertTrue(service.hasReadAccess(10L, 2L));
        assertFalse(service.hasReadGrant(10L, 3L));
    }

    @Test
    void revokesGrantAndListsSharedWithMe() {
        UserAccount owner = account(1L, "owner@example.com");
        UserAccount grantee = account(2L, "grantee@example.com");
        VaultFile ownedFile = file(10L, owner, "shared.txt");
        FilePermission grant = new FilePermission(ownedFile, grantee, Permission.READ);
        ReflectionTestUtils.setField(grant, "id", 55L);

        when(files.findByIdAndOwnerId(10L, 1L)).thenReturn(Optional.of(ownedFile));
        when(permissions.findByFileIdAndGranteeId(10L, 2L)).thenReturn(Optional.of(grant));
        service.revoke(1L, 10L, 2L);
        verify(permissions).delete(grant);
        verify(permissions).flush();

        when(permissions.findByGranteeIdOrderByIdDesc(eq(2L), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(grant)));
        var page = service.listSharedWithMe(2L, 0, 10);
        assertEquals(1, page.totalElements());
        assertEquals("shared.txt", page.content().get(0).originalName());
        assertEquals("owner@example.com", page.content().get(0).ownerEmail());
    }
}
