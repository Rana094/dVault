package com.dvault.analytics;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class AnalyticsService {
    public record Summary(long clicks,long downloads,long pendingEvents,long files,long usedBytes,long shortLinks,long shares) {}
    private final ClickLogRepository clicks; private final DownloadLogRepository downloads;
    private final AnalyticsOutbox outbox; private final AnalyticsUsageRepository usage;
    public AnalyticsService(ClickLogRepository clicks,DownloadLogRepository downloads,AnalyticsOutbox outbox,AnalyticsUsageRepository usage) {
        this.clicks=clicks; this.downloads=downloads; this.outbox=outbox; this.usage=usage;
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Summary summary(Long owner) {
        var u=usage.usage(owner);
        return new Summary(clicks.countByOwnerId(owner),downloads.countByOwnerId(owner),outbox.pendingCount(owner),u.files(),u.usedBytes(),u.shortLinks(),u.shares());
    }
}
