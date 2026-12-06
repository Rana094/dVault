package com.dvault.admin;

import com.dvault.user.UserAccount;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminService {
    private final AdminRepository users;
    public AdminService(AdminRepository users) { this.users = users; }
    public record UserView(Long id, String email, UserAccount.Status status, Instant createdAt) {
        static UserView from(UserAccount user) { return new UserView(user.getId(), user.getEmail(), user.getStatus(), user.getCreatedAt()); }
    }
    public record UserPage(List<UserView> content, int page, int size, long totalElements, int totalPages) {}
    public record Summary(long users, long activeUsers, long files, long usedBytes) {}
    @Transactional(readOnly = true)
    public UserPage list(int page, int size) {
        if (page < 0 || size < 1 || size > 100) throw new AdminException(400, "INVALID_PAGE", "Use a nonnegative page and size 1–100");
        var result = users.findAll(PageRequest.of(page, size, Sort.by("id"))).map(UserView::from);
        return new UserPage(result.getContent(), page, size, result.getTotalElements(), result.getTotalPages());
    }
    @Transactional(readOnly = true)
    public Summary summary() { return new Summary(users.count(), users.countByStatus(UserAccount.Status.ACTIVE), users.fileCount(), users.usedBytes()); }
    @Transactional
    public void status(Long actor, Long id, UserAccount.Status status) {
        if (actor.equals(id) && status == UserAccount.Status.SUSPENDED)
            throw new AdminException(409, "SELF_SUSPENSION", "You cannot suspend your own account");
        if (users.setStatus(id, status) == 0) throw new AdminException(404, "USER_NOT_FOUND", "User not found");
    }
}
