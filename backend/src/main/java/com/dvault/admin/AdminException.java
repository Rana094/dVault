package com.dvault.admin;

class AdminException extends RuntimeException {
    final int status; final String code;
    AdminException(int status, String code, String message) { super(message); this.status = status; this.code = code; }
}
