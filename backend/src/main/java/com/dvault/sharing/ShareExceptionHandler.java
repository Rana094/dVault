package com.dvault.sharing;
import com.dvault.common.ApiError;
import com.dvault.storage.StorageException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

@RestControllerAdvice(assignableTypes={ShareController.class,ShareRedemptionController.class,GuestTransferController.class})
public class ShareExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ShareExceptionHandler.class);

    @ExceptionHandler(StorageException.class)
    ResponseEntity<ApiError> storage(StorageException ex, HttpServletRequest request) {
        if (ex.getStatus() == HttpStatus.PAYLOAD_TOO_LARGE) {
            return ResponseEntity.status(413).body(ApiError.of(413, "FILE_TOO_LARGE", ex.getMessage(), request.getRequestURI()));
        }
        log.warn("Storage operation failed on {}: {} ({})", request.getRequestURI(), ex.getCode(), ex.getMessage(), ex);
        if (request.getRequestURI().startsWith("/api/public/guest-transfers")) {
            return ResponseEntity.status(503).body(ApiError.of(503, "UPLOAD_UNAVAILABLE", "Temporary file storage is unavailable. Please try again.", request.getRequestURI()));
        }
        return ResponseEntity.status(503).body(ApiError.of(503, "DOWNLOAD_UNAVAILABLE", "File download is unavailable", request.getRequestURI()));
    }
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ResponseEntity<ApiError> tooLarge(HttpServletRequest request) {
        return ResponseEntity.status(413).body(ApiError.of(413, "FILE_TOO_LARGE", "Instant transfers are limited to 10 MB. Sign in to send larger files.", request.getRequestURI()));
    }
    @ExceptionHandler(MissingServletRequestPartException.class)
    ResponseEntity<ApiError> missingPart(HttpServletRequest request) {
        return ResponseEntity.badRequest().body(ApiError.of(400, "INVALID_FILE", "Select a file to send.", request.getRequestURI()));
    }
    @ExceptionHandler(ShareException.class) ResponseEntity<ApiError> handle(ShareException ex,HttpServletRequest request) { return ResponseEntity.status(ex.status).headers(headers -> { if(ex.status==429) headers.set("Retry-After","60"); }).body(ApiError.of(ex.status,ex.code,ex.getMessage(),request.getRequestURI())); }
    @ExceptionHandler(MethodArgumentTypeMismatchException.class) ResponseEntity<ApiError> invalid(HttpServletRequest request) { return ResponseEntity.badRequest().body(ApiError.of(400,"INVALID_PARAMETER","Use numeric identifiers and pagination",request.getRequestURI())); }
}
