package com.dvault.sharing;

import com.dvault.security.AccountPrincipal;
import com.dvault.storage.StorageProvider;
import com.dvault.vault.FilenameSanitizer;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.io.InputStream;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController @RequestMapping("/api/public/shares")
public class ShareRedemptionController {
    private final ShareRedemptionService service; private final RedemptionRateLimiter limiter; private final StorageProvider storage;
    public ShareRedemptionController(ShareRedemptionService service,RedemptionRateLimiter limiter,StorageProvider storage) { this.service=service; this.limiter=limiter; this.storage=storage; }
    @PostMapping("/redeem")
    public ResponseEntity<ShareRedemptionService.Preview> redeem(@Valid @RequestBody RedemptionInput input,@AuthenticationPrincipal AccountPrincipal user,HttpServletRequest request) {
        limiter.check(request.getRemoteAddr());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.redeem(input,user==null?null:user.getAccountId()));
    }
    @PostMapping("/download")
    public ResponseEntity<StreamingResponseBody> download(
            @Valid @RequestBody RedemptionInput input,
            @AuthenticationPrincipal AccountPrincipal user,
            @RequestHeader(value = "X-Dvault-Transfer", required = false) String transferMode,
            HttpServletRequest request) {
        limiter.check(request.getRemoteAddr());
        // Transaction commits before opening storage; a failed read/stream consumes the reserved slot.
        var download = service.reserve(input, user == null ? null : user.getAccountId());
        InputStream source = storage.get(download.objectKey());
        StreamingResponseBody body = output -> {
            try (source) {
                source.transferTo(output);
                output.flush();
            }
        };
        boolean fetchTransfer = "fetch".equalsIgnoreCase(transferMode);
        var response = ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .header("Referrer-Policy", "no-referrer")
                .contentLength(download.sizeBytes());
        if (fetchTransfer) {
            return response
                    .contentType(MediaType.parseMediaType("application/vnd.dvault.blob"))
                    .body(body);
        }
        return response
                .header(HttpHeaders.CONTENT_DISPOSITION, FilenameSanitizer.attachmentHeader(download.filename()))
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .body(body);
    }
}
