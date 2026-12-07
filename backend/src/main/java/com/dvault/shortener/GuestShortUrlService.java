package com.dvault.shortener;

import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class GuestShortUrlService {
    private static final Logger log = LoggerFactory.getLogger(GuestShortUrlService.class);
    private static final int MAX_BATCHES_PER_SWEEP = 10;

    private final GuestShortUrlRepository guestUrls;
    private final ShortUrlRepository accountUrls;
    private final AliasGenerator generator;
    private final TransactionTemplate requiresNewTx;
    private final long ttlSeconds;
    private final Clock clock;

    public record Created(String alias, String targetUrl, Instant expiresAt, long ttlSeconds) {}

    @Autowired
    public GuestShortUrlService(
            GuestShortUrlRepository guestUrls,
            ShortUrlRepository accountUrls,
            AliasGenerator generator,
            PlatformTransactionManager transactionManager,
            @Value("${dvault.guest.short-url-ttl-seconds:600}") long ttlSeconds) {
        this(guestUrls, accountUrls, generator, transactionManager, ttlSeconds, Clock.systemUTC());
    }

    GuestShortUrlService(
            GuestShortUrlRepository guestUrls,
            ShortUrlRepository accountUrls,
            AliasGenerator generator,
            PlatformTransactionManager transactionManager,
            long ttlSeconds,
            Clock clock) {
        this.guestUrls = guestUrls;
        this.accountUrls = accountUrls;
        this.generator = generator;
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.ttlSeconds = Math.max(1L, ttlSeconds);
        this.clock = clock;
    }

    @Transactional
    public Created create(String rawTargetUrl) {
        String target = validateTarget(rawTargetUrl);
        String alias = allocateAlias();
        Instant now = clock.instant();
        Instant expiresAt = now.plusSeconds(ttlSeconds);
        try {
            GuestShortUrl saved = guestUrls.saveAndFlush(new GuestShortUrl(alias, target, expiresAt, now));
            return new Created(saved.getAlias(), saved.getTargetUrl(), saved.getExpiresAt(), ttlSeconds);
        } catch (DataIntegrityViolationException conflict) {
            throw new ShortUrlException(HttpStatus.CONFLICT, "ALIAS_CONFLICT", "Could not allocate short alias; try again");
        }
    }

    @Transactional
    public Optional<URI> resolve(String alias) {
        var snapshot = guestUrls.findByAlias(alias);
        if (snapshot.isEmpty()) {
            return Optional.empty();
        }
        Instant now = clock.instant();
        if (!snapshot.get().getExpiresAt().isAfter(now)) {
            purgeSingle(snapshot.get().getId());
            throw expired();
        }
        var locked = guestUrls.lockByAlias(alias);
        if (locked.isEmpty()) {
            return Optional.empty();
        }
        GuestShortUrl link = locked.get();
        if (!link.getExpiresAt().isAfter(now)) {
            throw expired();
        }
        URI target;
        try {
            target = parseSafeHttpUri(link.getTargetUrl());
        } catch (IllegalArgumentException invalid) {
            throw new ShortUrlException(HttpStatus.GONE, "URL_UNAVAILABLE", "This short link is unavailable");
        }
        link.incrementClickCount();
        guestUrls.save(link);
        return Optional.of(target);
    }

    public int purgeExpired() {
        int totalPurged = 0;
        Instant cutoff = clock.instant();
        for (int batch = 0; batch < MAX_BATCHES_PER_SWEEP; batch++) {
            var expiredRows = guestUrls.findTop100ByExpiresAtLessThanEqualOrderByExpiresAtAsc(cutoff);
            if (expiredRows.isEmpty()) {
                break;
            }
            for (GuestShortUrl row : expiredRows) {
                purgeSingle(row.getId());
                totalPurged++;
            }
            if (expiredRows.size() < 100) {
                break;
            }
        }
        if (totalPurged > 0) {
            log.info("Purged {} expired guest short URL(s) from database", totalPurged);
        }
        return totalPurged;
    }

    private void purgeSingle(Long id) {
        requiresNewTx.executeWithoutResult(status -> guestUrls.deleteRowById(id));
    }

    private String allocateAlias() {
        for (int attempt = 0; attempt < 8; attempt++) {
            String candidate = generator.nextAlias();
            if (!accountUrls.existsByAlias(candidate) && !guestUrls.existsByAlias(candidate)) {
                return candidate;
            }
        }
        throw new ShortUrlException(HttpStatus.CONFLICT, "ALIAS_CONFLICT", "Could not allocate short alias; try again");
    }

    private String validateTarget(String raw) {
        if (raw == null || raw.isBlank()) {
            throw invalidTarget();
        }
        String target = raw.strip();
        if (target.length() > 2048) {
            throw invalidTarget();
        }
        try {
            parseSafeHttpUri(target);
        } catch (IllegalArgumentException invalid) {
            throw invalidTarget();
        }
        return target;
    }

    static URI parseSafeHttpUri(String raw) {
        if (raw == null || raw.chars().anyMatch(Character::isISOControl) || raw.contains("\\")) {
            throw new IllegalArgumentException();
        }
        URI uri = URI.create(raw);
        if (!("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
                || uri.getHost() == null || uri.getRawUserInfo() != null || uri.getPort() > 65535) {
            throw new IllegalArgumentException();
        }
        return uri;
    }

    private ShortUrlException invalidTarget() {
        return new ShortUrlException(HttpStatus.BAD_REQUEST, "INVALID_TARGET_URL",
                "Target URL must be a valid http or https URL without embedded credentials");
    }

    private ShortUrlException expired() {
        return new ShortUrlException(HttpStatus.GONE, "URL_UNAVAILABLE",
                "This temporary short link has expired and was removed");
    }
}
