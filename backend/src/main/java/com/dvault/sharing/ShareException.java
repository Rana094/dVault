package com.dvault.sharing;
class ShareException extends RuntimeException {
    final int status; final String code;
    ShareException(int status,String code,String message) { super(message); this.status=status; this.code=code; }
}
