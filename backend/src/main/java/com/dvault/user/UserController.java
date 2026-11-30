package com.dvault.user;

import com.dvault.auth.SessionUser;
import com.dvault.security.AccountPrincipal;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/users")
public class UserController {
    @GetMapping("/me")
    public SessionUser me(@AuthenticationPrincipal AccountPrincipal principal) {
        return SessionUser.from(principal);
    }
}
