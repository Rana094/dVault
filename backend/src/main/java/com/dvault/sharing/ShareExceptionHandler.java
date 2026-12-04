package com.dvault.sharing;
import com.dvault.common.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
@RestControllerAdvice(assignableTypes=ShareController.class)
public class ShareExceptionHandler {
    @ExceptionHandler(ShareException.class) ResponseEntity<ApiError> handle(ShareException ex,HttpServletRequest request) { return ResponseEntity.status(ex.status).body(ApiError.of(ex.status,ex.code,ex.getMessage(),request.getRequestURI())); }
    @ExceptionHandler(MethodArgumentTypeMismatchException.class) ResponseEntity<ApiError> invalid(HttpServletRequest request) { return ResponseEntity.badRequest().body(ApiError.of(400,"INVALID_PARAMETER","Use numeric identifiers and pagination",request.getRequestURI())); }
}
