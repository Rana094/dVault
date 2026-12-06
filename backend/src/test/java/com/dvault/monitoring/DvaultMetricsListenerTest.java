package com.dvault.monitoring;

import com.dvault.sharing.ShareDownloadEvent;
import com.dvault.shortener.ShortUrlClickEvent;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DvaultMetricsListenerTest {
    @Test
    void registersLowCardinalityCountersStartingAtZero() {
        var registry = new SimpleMeterRegistry();
        new DvaultMetricsListener(registry);

        var redirects = registry.get("dvault.short.url.redirects").counter();
        var downloads = registry.get("dvault.share.downloads").counter();
        assertEquals(0.0, redirects.count());
        assertEquals(0.0, downloads.count());
        assertTrue(redirects.getId().getTags().isEmpty());
        assertTrue(downloads.getId().getTags().isEmpty());
    }

    @Test
    void incrementsRedirectCounterOnShortUrlClickEvent() {
        var registry = new SimpleMeterRegistry();
        var listener = new DvaultMetricsListener(registry);

        listener.onShortUrlClick(new ShortUrlClickEvent(UUID.randomUUID(), Instant.now(), 10L, 42L));
        listener.onShortUrlClick(new ShortUrlClickEvent(UUID.randomUUID(), Instant.now(), 11L, 43L));

        assertEquals(2.0, registry.get("dvault.short.url.redirects").counter().count());
        assertEquals(0.0, registry.get("dvault.share.downloads").counter().count());
    }

    @Test
    void incrementsDownloadCounterOnShareDownloadEvent() {
        var registry = new SimpleMeterRegistry();
        var listener = new DvaultMetricsListener(registry);

        listener.onShareDownload(new ShareDownloadEvent(UUID.randomUUID(), Instant.now(), 10L, 5L, 99L));

        assertEquals(1.0, registry.get("dvault.share.downloads").counter().count());
        assertEquals(0.0, registry.get("dvault.short.url.redirects").counter().count());
    }
}
