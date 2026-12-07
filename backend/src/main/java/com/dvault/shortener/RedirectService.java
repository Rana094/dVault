package com.dvault.shortener;

import java.net.URI;
import java.time.Instant;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RedirectService {
    private final ShortUrlRepository urls;
    private final ApplicationEventPublisher events;
    private final GuestShortUrlService guestUrls;

    public RedirectService(ShortUrlRepository urls, ApplicationEventPublisher events) {
        this(urls, events, null);
    }

    @Autowired
    public RedirectService(
            ShortUrlRepository urls,
            ApplicationEventPublisher events,
            GuestShortUrlService guestUrls) {
        this.urls = urls;
        this.events = events;
        this.guestUrls = guestUrls;
    }

    @Transactional
    public URI resolve(String alias) {
        if (!alias.matches("[a-z0-9][a-z0-9_-]{2,31}")) throw missing();
        var found = urls.findByAlias(alias);
        if (found.isEmpty()) {
            if (guestUrls != null) {
                return guestUrls.resolve(alias).orElseThrow(this::missing);
            }
            throw missing();
        }
        var link = found.get();
        Instant now = Instant.now();
        if (!link.isActive() || (link.getExpiresAt() != null && !link.getExpiresAt().isAfter(now)))
            throw new ShortUrlException(HttpStatus.GONE, "URL_UNAVAILABLE", "This short link is inactive or expired");
        URI target;
        try {
            target = GuestShortUrlService.parseSafeHttpUri(link.getTargetUrl());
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
