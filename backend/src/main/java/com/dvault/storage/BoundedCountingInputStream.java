package com.dvault.storage;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;

final class BoundedCountingInputStream extends FilterInputStream {
    private final long maxBytes;
    private long bytesRead;

    BoundedCountingInputStream(InputStream in, long maxBytes) {
        super(in);
        this.maxBytes = maxBytes;
    }

    @Override
    public int read() throws IOException {
        int value = super.read();
        if (value != -1) {
            record(1);
        }
        return value;
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        int count = super.read(buffer, offset, length);
        if (count > 0) {
            record(count);
        }
        return count;
    }

    long getBytesRead() { return bytesRead; }

    private void record(int delta) {
        bytesRead += delta;
        if (bytesRead > maxBytes) {
            throw StorageException.payloadTooLarge("Stream exceeded maximum allowed size of " + maxBytes + " bytes");
        }
    }
}
