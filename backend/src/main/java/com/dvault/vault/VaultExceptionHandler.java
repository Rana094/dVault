package com.dvault.vault;

import com.dvault.common.ApiError;
import com.dvault.storage.StorageException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

@RestControllerAdvice(assignableTypes = {VaultFileController.class, VaultFolderController.class, FilePermissionController.class})
public class VaultExceptionHandler {

    @ExceptionHandler(VaultException.class)
    ResponseEntity<ApiError> handleVault(VaultException ex, HttpServletRequest request) {
        return ResponseEntity.status(ex.status)
                .body(ApiError.of(ex.status.value(), ex.code, ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(StorageException.class)
    ResponseEntity<ApiError> handleStorage(StorageException ex, HttpServletRequest request) {
        return ResponseEntity.status(ex.getStatus())
                .body(ApiError.of(ex.getStatus().value(), ex.getCode(), ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ResponseEntity<ApiError> handleMaxUpload(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
                .body(ApiError.of(413, "FILE_TOO_LARGE", "Uploaded file exceeds maximum allowed size", request.getRequestURI()));
    }

    @ExceptionHandler({MissingServletRequestPartException.class, MethodArgumentTypeMismatchException.class})
    ResponseEntity<ApiError> handleBadParam(HttpServletRequest request) {
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "INVALID_FILE_REQUEST", "Invalid file request parameters", request.getRequestURI()));
    }
}
