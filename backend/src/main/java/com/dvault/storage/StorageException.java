package com.dvault.storage;

import org.springframework.http.HttpStatus;

public class StorageException extends RuntimeException {
    private final HttpStatus status;
    private final String code;

    public StorageException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public StorageException(HttpStatus status, String code, String message, Throwable cause) {
        super(message, cause);
        this.status = status;
        this.code = code;
    }

    public HttpStatus getStatus() { return status; }
    public String getCode() { return code; }

    public static StorageException invalidInput(String message) {
        return new StorageException(HttpStatus.BAD_REQUEST, "STORAGE_INVALID_INPUT", message);
    }

    public static StorageException payloadTooLarge(String message) {
        return new StorageException(HttpStatus.PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE", message);
    }

    public static StorageException notFound(String message) {
        return new StorageException(HttpStatus.NOT_FOUND, "OBJECT_NOT_FOUND", message);
    }

    public static StorageException ioFailure(String message, Throwable cause) {
        return new StorageException(HttpStatus.INTERNAL_SERVER_ERROR, "STORAGE_IO_ERROR", message, cause);
    }
}
