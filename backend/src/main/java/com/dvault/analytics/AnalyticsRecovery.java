package com.dvault.analytics;

import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.*;

@Configuration @EnableScheduling
@ConditionalOnProperty(name="dvault.analytics.recovery-enabled",havingValue="true",matchIfMissing=true)
public class AnalyticsRecovery {
    private final AnalyticsOutbox outbox;
    private final AnalyticsObserver observer;
    public AnalyticsRecovery(AnalyticsOutbox outbox,AnalyticsObserver observer) { this.outbox=outbox; this.observer=observer; }
    @Scheduled(fixedDelayString="${dvault.analytics.retry-delay-ms:60000}",initialDelayString="${dvault.analytics.retry-delay-ms:60000}")
    public void recover() {
        try { outbox.pending().forEach(observer::retry); }
        catch(RuntimeException failed) { LoggerFactory.getLogger(AnalyticsRecovery.class).warn("Analytics recovery unavailable; pending events remain in the database."); }
    }
}
