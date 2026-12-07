package com.dvault.shortener;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/public/guest-urls")
public class GuestShortUrlController {
    private final GuestShortUrlService service;
    private final GuestShortUrlRateLimiter limiter;

    public GuestShortUrlController(GuestShortUrlService service, GuestShortUrlRateLimiter limiter) {
        this.service = service;
        this.limiter = limiter;
    }

    public record CreateGuestUrlRequest(@NotBlank @Size(max = 2048) String targetUrl) {}

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<GuestShortUrlService.Created> create(
            @Valid @RequestBody CreateGuestUrlRequest input,
            HttpServletRequest request) {
        limiter.check(request.getRemoteAddr());
        var created = service.create(input.targetUrl());
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(created);
    }
}
