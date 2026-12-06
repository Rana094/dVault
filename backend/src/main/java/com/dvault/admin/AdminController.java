package com.dvault.admin;

import com.dvault.security.AccountPrincipal;
import com.dvault.user.UserAccount;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminController {
    private final AdminService service;
    public AdminController(AdminService service) { this.service = service; }
    public record StatusInput(@NotNull UserAccount.Status status) {}
    @GetMapping("/users") public AdminService.UserPage users(@RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="10") int size) { return service.list(page, size); }
    @GetMapping("/summary") public AdminService.Summary summary() { return service.summary(); }
    @PatchMapping("/users/{id}/status") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void status(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable Long id, @Valid @RequestBody StatusInput input) { service.status(actor.getAccountId(), id, input.status()); }
}
