package com.dvault.admin;

import com.dvault.common.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

@RestControllerAdvice(assignableTypes = AdminController.class)
public class AdminExceptionHandler {
    @ExceptionHandler(AdminException.class)
    ResponseEntity<ApiError> handle(AdminException ex, HttpServletRequest request) { return ResponseEntity.status(ex.status).body(ApiError.of(ex.status, ex.code, ex.getMessage(), request.getRequestURI())); }
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ApiError> invalid(HttpServletRequest request) { return ResponseEntity.badRequest().body(ApiError.of(400, "INVALID_PARAMETER", "Use numeric identifiers and pagination", request.getRequestURI())); }
}
