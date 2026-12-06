package com.dvault.shortener;

import java.net.URI;
import java.time.Instant;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RedirectService {
    private final ShortUrlRepository urls;
    private final ApplicationEventPublisher events;
    public RedirectService(ShortUrlRepository urls, ApplicationEventPublisher events) {
        this.urls = urls;
        this.events = events;
    }
    @Transactional
    public URI resolve(String alias) {
        if (!alias.matches("[a-z0-9][a-z0-9_-]{2,31}")) throw missing();
        var link = urls.findByAlias(alias).orElseThrow(this::missing);
        Instant now = Instant.now();
        if (!link.isActive() || (link.getExpiresAt() != null && !link.getExpiresAt().isAfter(now)))
            throw new ShortUrlException(HttpStatus.GONE, "URL_UNAVAILABLE", "This short link is inactive or expired");
        URI target;
        try {
            String raw = link.getTargetUrl();
            if (raw.chars().anyMatch(Character::isISOControl) || raw.contains("\\")) throw new IllegalArgumentException();
            target = URI.create(raw);
            if (!("https".equalsIgnoreCase(target.getScheme()) || "http".equalsIgnoreCase(target.getScheme()))
                    || target.getHost() == null || target.getRawUserInfo() != null || target.getPort() > 65535)
                throw new IllegalArgumentException();
        } catch (IllegalArgumentException invalid) {
            throw new ShortUrlException(HttpStatus.GONE, "URL_UNAVAILABLE", "This short link is unavailable");
        }
        events.publishEvent(new ShortUrlClickEvent(UUID.randomUUID(), now, link.getOwnerAccountId(), link.getId()));
        return target;
    }
    private ShortUrlException missing() {
        return new ShortUrlException(HttpStatus.NOT_FOUND, "URL_NOT_FOUND", "Short link not found");
    }
}
