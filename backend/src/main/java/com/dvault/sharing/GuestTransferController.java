package com.dvault.sharing;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.io.IOException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/public/guest-transfers")
public class GuestTransferController {
    private final GuestTransferService service;
    private final RedemptionRateLimiter limiter;

    public GuestTransferController(GuestTransferService service, RedemptionRateLimiter limiter) {
        this.service = service;
        this.limiter = limiter;
    }

    public record RevokeRequest(@NotBlank String token) {
        @Override
        public String toString() {
            return "RevokeGuestTransfer[redacted]";
        }
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<GuestTransferService.Created> upload(
            @RequestParam("file") MultipartFile file,
            HttpServletRequest request) throws IOException {
        limiter.check(request.getRemoteAddr());
        if (file == null || file.isEmpty()) {
            throw new ShareException(400, "INVALID_FILE", "Select a non-empty file to send.");
        }
        try (var stream = file.getInputStream()) {
            var created = service.upload(
                    file.getOriginalFilename(),
                    file.getContentType(),
                    file.getSize(),
                    stream);
            return ResponseEntity.status(HttpStatus.CREATED)
                    .cacheControl(CacheControl.noStore())
                    .body(created);
        }
    }

    @PostMapping(path = "/revoke", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Void> revoke(
            @Valid @RequestBody RevokeRequest input,
            HttpServletRequest request) {
        limiter.check(request.getRemoteAddr());
        service.revoke(input.token());
        return ResponseEntity.noContent()
                .cacheControl(CacheControl.noStore())
                .build();
    }
}
