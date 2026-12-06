package com.dvault.analytics;

import com.dvault.common.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.dao.DataAccessException;
import org.springframework.http.*;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice(assignableTypes=AnalyticsController.class)
public class AnalyticsExceptionHandler {
    @ExceptionHandler({DataAccessException.class,TransactionException.class})
    ResponseEntity<ApiError> unavailable(HttpServletRequest request) {
        return ResponseEntity.status(503).cacheControl(CacheControl.noStore())
            .body(ApiError.of(503,"ANALYTICS_UNAVAILABLE","Activity is temporarily unavailable. Please retry.",request.getRequestURI()));
    }
}
