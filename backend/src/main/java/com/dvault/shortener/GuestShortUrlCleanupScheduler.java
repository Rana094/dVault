package com.dvault.shortener;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class GuestShortUrlCleanupScheduler {
    private final GuestShortUrlService guestShortUrls;

    public GuestShortUrlCleanupScheduler(GuestShortUrlService guestShortUrls) {
        this.guestShortUrls = guestShortUrls;
    }

    @Scheduled(fixedDelayString = "${dvault.guest.cleanup-interval-ms:60000}")
    public void cleanupExpiredGuestShortUrls() {
        guestShortUrls.purgeExpired();
    }
}
