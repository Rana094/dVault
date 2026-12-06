package com.dvault.monitoring;

import com.dvault.sharing.ShareDownloadEvent;
import com.dvault.shortener.ShortUrlClickEvent;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
public class DvaultMetricsListener {
    private final Counter shortUrlRedirects;
    private final Counter shareDownloads;

    public DvaultMetricsListener(MeterRegistry registry) {
        this.shortUrlRedirects = Counter.builder("dvault.short.url.redirects")
            .description("Total accepted short-link redirects")
            .register(registry);
        this.shareDownloads = Counter.builder("dvault.share.downloads")
            .description("Total authorized share-download reservations")
            .register(registry);
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onShortUrlClick(ShortUrlClickEvent event) {
        shortUrlRedirects.increment();
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onShareDownload(ShareDownloadEvent event) {
        shareDownloads.increment();
    }
}
