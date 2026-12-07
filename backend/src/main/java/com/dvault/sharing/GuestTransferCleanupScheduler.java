package com.dvault.sharing;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class GuestTransferCleanupScheduler {
    private final GuestTransferService guestTransfers;

    public GuestTransferCleanupScheduler(GuestTransferService guestTransfers) {
        this.guestTransfers = guestTransfers;
    }

    @Scheduled(fixedDelayString = "${dvault.guest.cleanup-interval-ms:60000}")
    public void cleanupExpiredTransfers() {
        guestTransfers.purgeExpired();
    }
}
