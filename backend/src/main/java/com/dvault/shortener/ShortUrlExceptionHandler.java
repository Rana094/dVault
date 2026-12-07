package com.dvault.shortener;

import com.dvault.common.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

@RestControllerAdvice(assignableTypes = {ShortUrlController.class, RedirectController.class, GuestShortUrlController.class})
public class ShortUrlExceptionHandler {
    @ExceptionHandler(ShortUrlException.class)
    ResponseEntity<ApiError> handle(ShortUrlException exception, HttpServletRequest request) {
        return ResponseEntity.status(exception.status)
            .headers(headers -> {
                if (exception.status == HttpStatus.TOO_MANY_REQUESTS) headers.set("Retry-After", "60");
            })
            .body(ApiError.of(exception.status.value(), exception.code, exception.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ApiError> parameter(HttpServletRequest request) {
        return ResponseEntity.badRequest().body(ApiError.of(400, "INVALID_PARAMETER",
            "URL identifiers and pagination parameters must be integers", request.getRequestURI()));
    }
}
