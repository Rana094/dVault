package com.dvault.sharing;
import com.dvault.common.ApiError;
import com.dvault.storage.StorageException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

@RestControllerAdvice(assignableTypes={ShareController.class,ShareRedemptionController.class,GuestTransferController.class})
public class ShareExceptionHandler {
    @ExceptionHandler(StorageException.class)
    ResponseEntity<ApiError> storage(StorageException ex, HttpServletRequest request) {
        if (ex.getStatus() == HttpStatus.PAYLOAD_TOO_LARGE) {
            return ResponseEntity.status(413).body(ApiError.of(413, "FILE_TOO_LARGE", ex.getMessage(), request.getRequestURI()));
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
