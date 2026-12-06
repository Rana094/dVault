package com.dvault.vault;

import org.springframework.http.HttpStatus;

public class VaultException extends RuntimeException {
    final HttpStatus status;
    final String code;

    VaultException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    static VaultException notFound(String message) {
        return new VaultException(HttpStatus.NOT_FOUND, "FILE_NOT_FOUND", message);
    }

    static VaultException invalidInput(String message) {
        return new VaultException(HttpStatus.BAD_REQUEST, "INVALID_FILE_REQUEST", message);
    }

    static VaultException quotaExceeded(String message) {
        return new VaultException(HttpStatus.PAYLOAD_TOO_LARGE, "QUOTA_EXCEEDED", message);
    }

    static VaultException conflict(String code, String message) {
        return new VaultException(HttpStatus.CONFLICT, code, message);
    }
}
