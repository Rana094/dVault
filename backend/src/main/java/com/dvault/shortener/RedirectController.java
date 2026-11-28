package com.dvault.shortener;

import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class RedirectController {
    private final RedirectService redirects;
    public RedirectController(RedirectService redirects) { this.redirects = redirects; }
    @GetMapping("/u/{alias}")
    public ResponseEntity<Void> redirect(@PathVariable String alias) {
        return ResponseEntity.status(HttpStatus.FOUND).location(redirects.resolve(alias))
            .cacheControl(CacheControl.noStore()).header("Referrer-Policy", "no-referrer").build();
    }
}
