package com.dvault.sharing;

import com.dvault.storage.StorageException;
import com.dvault.storage.StorageKeys;
import com.dvault.storage.StorageProvider;
import com.dvault.vault.FilenameSanitizer;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class GuestTransferService {
    public static final long HARD_MAX_FILE_SIZE_BYTES = 10L * 1024L * 1024L;
    private static final Logger log = LoggerFactory.getLogger(GuestTransferService.class);
    private static final int MAX_BATCHES_PER_SWEEP = 10;

    private final GuestTransferRepository repository;
    private final StorageProvider storage;
    private final TransactionTemplate requiresNewTx;
    private final long maxFileSizeBytes;
    private final long ttlSeconds;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public record Created(
            String token,
            String filename,
            long sizeBytes,
            String contentType,
            Instant expiresAt,
            long ttlSeconds) {
        @Override
        public String toString() {
            return "GuestTransferCreated[redacted]";
        }
    }

    @Autowired
    public GuestTransferService(
            GuestTransferRepository repository,
            StorageProvider storage,
            PlatformTransactionManager transactionManager,
            @Value("${dvault.guest.max-file-size-bytes:10485760}") long maxFileSizeBytes,
            @Value("${dvault.guest.ttl-seconds:600}") long ttlSeconds) {
        this(repository, storage, transactionManager, maxFileSizeBytes, ttlSeconds, Clock.systemUTC());
    }

    GuestTransferService(
            GuestTransferRepository repository,
            StorageProvider storage,
            PlatformTransactionManager transactionManager,
            long maxFileSizeBytes,
            long ttlSeconds,
            Clock clock) {
        this.repository = repository;
        this.storage = storage;
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.maxFileSizeBytes = Math.min(Math.max(1L, maxFileSizeBytes), HARD_MAX_FILE_SIZE_BYTES);
        this.ttlSeconds = Math.max(1L, ttlSeconds);
        this.clock = clock;
    }

    @Transactional
    public Created upload(String rawFilename, String contentType, long sizeBytes, InputStream data) {
        if (data == null || sizeBytes <= 0) {
            throw new ShareException(400, "INVALID_FILE", "Select a non-empty file to send.");
        }
        if (sizeBytes > maxFileSizeBytes) {
            throw new ShareException(
                    413,
                    "FILE_TOO_LARGE",
                    "Instant transfers are limited to 10 MB. Sign in to send larger files.");
        }

        String safeName = FilenameSanitizer.sanitize(rawFilename);
        String safeType = StorageKeys.normalizeContentType(contentType);
        String objectKey = StorageKeys.generateGuestObjectKey();
        var bounded = new MaxSizeInputStream(data, maxFileSizeBytes);
        var stored = storage.put(objectKey, bounded, sizeBytes, safeType);

        try {
            if (stored.sizeBytes() > maxFileSizeBytes) {
                throw new ShareException(
                        413,
                        "FILE_TOO_LARGE",
                        "Instant transfers are limited to 10 MB. Sign in to send larger files.");
            }
            String token = generateToken();
            Instant now = clock.instant();
            Instant expiresAt = now.plusSeconds(ttlSeconds);
            GuestTransfer entity = new GuestTransfer(
                    ShareLinkFactory.hash(token),
                    stored.objectKey(),
                    safeName,
                    safeType,
                    stored.sizeBytes(),
                    expiresAt,
                    now);
            repository.saveAndFlush(entity);
            return new Created(token, safeName, stored.sizeBytes(), safeType, expiresAt, ttlSeconds);
        } catch (RuntimeException ex) {
            deleteStorageObjectQuietly(stored.objectKey());
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public Optional<ShareRedemptionService.Preview> redeem(String token) {
        if (token == null || !token.matches("[a-f0-9]{64}")) {
            return Optional.empty();
        }
        var found = repository.findByTokenHash(ShareLinkFactory.hash(token));
        if (found.isEmpty()) {
            return Optional.empty();
        }
        GuestTransfer transfer = found.get();
        if (!transfer.getExpiresAt().isAfter(clock.instant())) {
            purgeSingle(transfer.getId(), transfer.getObjectKey());
            throw expired();
        }
        return Optional.of(new ShareRedemptionService.Preview(
                transfer.getOriginalName(),
                transfer.getSizeBytes(),
                ShareLink.Policy.PUBLIC,
                transfer.getExpiresAt()));
    }

    @Transactional
    public Optional<ShareRedemptionService.Download> reserve(String token) {
        if (token == null || !token.matches("[a-f0-9]{64}")) {
            return Optional.empty();
        }
        String hash = ShareLinkFactory.hash(token);
        var snapshot = repository.findByTokenHash(hash);
        if (snapshot.isEmpty()) {
            return Optional.empty();
        }
        if (!snapshot.get().getExpiresAt().isAfter(clock.instant())) {
            purgeSingle(snapshot.get().getId(), snapshot.get().getObjectKey());
            throw expired();
        }
        var locked = repository.lockByTokenHash(hash);
        if (locked.isEmpty()) {
            return Optional.empty();
        }
        GuestTransfer transfer = locked.get();
        if (!transfer.getExpiresAt().isAfter(clock.instant())) {
            throw expired();
        }
        transfer.incrementDownloadCount();
        repository.save(transfer);
        return Optional.of(new ShareRedemptionService.Download(
                transfer.getOriginalName(),
                transfer.getSizeBytes(),
                transfer.getObjectKey()));
    }

    public void revoke(String token) {
        if (token == null || !token.matches("[a-f0-9]{64}")) {
            throw new ShareException(404, "SHARE_NOT_FOUND", "Transfer not found");
        }
        String hash = ShareLinkFactory.hash(token);
        GuestTransfer transfer = repository.findByTokenHash(hash)
                .orElseThrow(() -> new ShareException(404, "SHARE_NOT_FOUND", "Transfer not found"));
        if (!purgeSingle(transfer.getId(), transfer.getObjectKey())) {
            throw new ShareException(503, "REVOKE_FAILED", "Could not delete temporary file right now. Try again.");
        }
    }

    public int purgeExpired() {
        int totalPurged = 0;
        Instant cutoff = clock.instant();
        for (int batch = 0; batch < MAX_BATCHES_PER_SWEEP; batch++) {
            var expiredRows = repository.findTop100ByExpiresAtLessThanEqualOrderByExpiresAtAsc(cutoff);
            if (expiredRows.isEmpty()) {
                break;
            }
            int batchPurged = 0;
            for (GuestTransfer transfer : expiredRows) {
                if (purgeSingle(transfer.getId(), transfer.getObjectKey())) {
                    batchPurged++;
                    totalPurged++;
                }
            }
            if (batchPurged == 0 || expiredRows.size() < 100) {
                break;
            }
        }
        if (totalPurged > 0) {
            log.info("Purged {} expired guest transfer(s) from storage and database", totalPurged);
        }
        return totalPurged;
    }

    private boolean purgeSingle(Long id, String objectKey) {
        try {
            storage.delete(objectKey);
        } catch (StorageException ex) {
            if (ex.getStatus() != HttpStatus.NOT_FOUND) {
                log.warn("Could not delete expired guest object {}: {}", objectKey, ex.getMessage());
                return false;
            }
        } catch (RuntimeException ex) {
            log.warn("Could not delete expired guest object {}: {}", objectKey, ex.getMessage());
            return false;
        }
        requiresNewTx.executeWithoutResult(status -> repository.deleteRowById(id));
        return true;
    }

    private void deleteStorageObjectQuietly(String objectKey) {
        try {
            storage.delete(objectKey);
        } catch (RuntimeException ex) {
            log.warn("Cleanup failed for guest object {}: {}", objectKey, ex.getMessage());
        }
    }

    private String generateToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private ShareException expired() {
        return new ShareException(
                410,
                "SHARE_EXPIRED",
                "This temporary transfer has expired and its file has been deleted.");
    }

    private static final class MaxSizeInputStream extends FilterInputStream {
        private final long maxBytes;
        private long readBytes;

        MaxSizeInputStream(InputStream in, long maxBytes) {
            super(in);
            this.maxBytes = maxBytes;
        }

        @Override
        public int read() throws IOException {
            int value = super.read();
            if (value != -1) {
                advance(1);
            }
            return value;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int count = super.read(b, off, len);
            if (count > 0) {
                advance(count);
            }
            return count;
        }

        private void advance(int delta) {
            readBytes += delta;
            if (readBytes > maxBytes) {
                throw StorageException.payloadTooLarge(
                        "Instant transfers are limited to 10 MB. Sign in to send larger files.");
            }
        }
    }
}
