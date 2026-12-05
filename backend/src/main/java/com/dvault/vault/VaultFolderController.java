package com.dvault.vault;

import com.dvault.security.AccountPrincipal;
import com.dvault.vault.VaultFolderService.FolderInput;
import com.dvault.vault.VaultFolderService.FolderListing;
import com.dvault.vault.VaultFolderService.FolderView;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/folders")
public class VaultFolderController {
    private final VaultFolderService service;

    public VaultFolderController(VaultFolderService service) {
        this.service = service;
    }

    @PostMapping
    public ResponseEntity<FolderView> create(@AuthenticationPrincipal AccountPrincipal user,
                                             @RequestBody FolderInput input) {
        FolderView created = service.create(user.getAccountId(), input);
        return ResponseEntity.created(URI.create("/api/folders/" + created.id())).body(created);
    }

    @GetMapping
    public FolderListing list(@AuthenticationPrincipal AccountPrincipal user,
                              @RequestParam(required = false) Long parentId) {
        return service.list(user.getAccountId(), parentId);
    }

    @GetMapping("/{id}")
    public FolderView get(@AuthenticationPrincipal AccountPrincipal user, @PathVariable Long id) {
        return service.get(user.getAccountId(), id);
    }

    @PatchMapping("/{id}")
    public FolderView update(@AuthenticationPrincipal AccountPrincipal user,
                             @PathVariable Long id,
                             @RequestBody FolderInput input) {
        return service.update(user.getAccountId(), id, input);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AccountPrincipal user, @PathVariable Long id) {
        service.delete(user.getAccountId(), id);
    }
}
