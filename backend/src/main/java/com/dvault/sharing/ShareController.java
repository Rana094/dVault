package com.dvault.sharing;

import com.dvault.security.AccountPrincipal;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/shares")
public class ShareController {
    private final ShareService service;

    public ShareController(ShareService service) {
        this.service = service;
    }

    @PostMapping
    public ResponseEntity<ShareDtos.Created> create(
            @AuthenticationPrincipal AccountPrincipal user,
            @Valid @RequestBody ShareDtos.Input input) {
        var result = service.create(user.getAccountId(), input);
        return ResponseEntity.created(URI.create("/api/shares/" + result.share().id()))
                .cacheControl(CacheControl.noStore())
                .body(result);
    }

    @GetMapping
    public ShareService.SharePage list(
            @AuthenticationPrincipal AccountPrincipal user,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size) {
        return service.list(user.getAccountId(), page, size);
    }

    @GetMapping("/{id}")
    public ShareDtos.View get(
            @AuthenticationPrincipal AccountPrincipal user,
            @PathVariable Long id) {
        return service.get(user.getAccountId(), id);
    }

    @GetMapping("/{id}/credentials")
    public ResponseEntity<ShareDtos.Credentials> credentials(
            @AuthenticationPrincipal AccountPrincipal user,
            @PathVariable Long id) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(service.credentials(user.getAccountId(), id));
    }

    @PutMapping("/{id}")
    public ShareDtos.View update(
            @AuthenticationPrincipal AccountPrincipal user,
            @PathVariable Long id,
            @Valid @RequestBody ShareDtos.Input input) {
        return service.update(user.getAccountId(), id, input);
    }

    @PostMapping("/{id}/revoke")
    public ShareDtos.View revoke(
            @AuthenticationPrincipal AccountPrincipal user,
            @PathVariable Long id) {
        return service.revoke(user.getAccountId(), id);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @AuthenticationPrincipal AccountPrincipal user,
            @PathVariable Long id) {
        service.delete(user.getAccountId(), id);
    }
}
