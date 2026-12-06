package com.dvault.vault;

import com.dvault.security.AccountPrincipal;
import com.dvault.vault.FilePermissionService.GrantRequest;
import com.dvault.vault.FilePermissionService.PermissionView;
import com.dvault.vault.FilePermissionService.SharedFilePage;
import java.io.InputStream;
import java.net.URI;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
public class FilePermissionController {
    private final FilePermissionService permissions;
    private final VaultFileService files;

    public FilePermissionController(FilePermissionService permissions, VaultFileService files) {
        this.permissions = permissions;
        this.files = files;
    }

    @PostMapping("/api/files/{fileId}/permissions")
    public ResponseEntity<PermissionView> grant(@AuthenticationPrincipal AccountPrincipal user,
                                                @PathVariable Long fileId,
                                                @RequestBody GrantRequest request) {
        if (request == null) {
            throw VaultException.invalidInput("Grant request is required");
        }
        PermissionView created = permissions.grant(user.getAccountId(), fileId, request.email());
        return ResponseEntity.created(URI.create("/api/files/" + fileId + "/permissions")).body(created);
    }

    @GetMapping("/api/files/{fileId}/permissions")
    public List<PermissionView> list(@AuthenticationPrincipal AccountPrincipal user, @PathVariable Long fileId) {
        return permissions.listForFile(user.getAccountId(), fileId);
    }

    @DeleteMapping("/api/files/{fileId}/permissions/{granteeId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@AuthenticationPrincipal AccountPrincipal user,
                       @PathVariable Long fileId,
                       @PathVariable Long granteeId) {
        permissions.revoke(user.getAccountId(), fileId, granteeId);
    }

    @GetMapping("/api/shared-files")
    public SharedFilePage sharedWithMe(@AuthenticationPrincipal AccountPrincipal user,
                                       @RequestParam(defaultValue = "0") int page,
                                       @RequestParam(defaultValue = "10") int size) {
        return permissions.listSharedWithMe(user.getAccountId(), page, size);
    }

    @GetMapping("/api/shared-files/{fileId}/download")
    public ResponseEntity<StreamingResponseBody> downloadShared(@AuthenticationPrincipal AccountPrincipal user,
                                                                @PathVariable Long fileId) {
        var download = files.openDownload(user.getAccountId(), fileId);
        var meta = download.metadata();
        StreamingResponseBody body = output -> {
            try (InputStream in = download.stream()) {
                in.transferTo(output);
            }
        };
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, FilenameSanitizer.attachmentHeader(meta.originalName()))
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(meta.contentType()))
                .contentLength(meta.sizeBytes())
                .body(body);
    }
}
