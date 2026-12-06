package com.dvault.analytics;

import com.dvault.sharing.ShareDownloadEvent;
import com.dvault.shortener.ShortUrlClickEvent;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.*;

@Component
public class AnalyticsObserver {
    private static final Logger log=LoggerFactory.getLogger(AnalyticsObserver.class);
    private final AnalyticsOutbox outbox;
    private final AnalyticsDelivery delivery;
    public AnalyticsObserver(AnalyticsOutbox outbox,AnalyticsDelivery delivery) { this.outbox=outbox; this.delivery=delivery; }
    // Capture joins the original transaction: rollback removes the event and its queue entry.
    @TransactionalEventListener(phase=TransactionPhase.BEFORE_COMMIT)
    public void capture(ShortUrlClickEvent e) { outbox.enqueue(new AnalyticsOutbox.Entry(e.eventId(),"CLICK",e.occurredAt(),e.ownerId(),e.linkId(),null)); }
    @TransactionalEventListener(phase=TransactionPhase.BEFORE_COMMIT)
    public void capture(ShareDownloadEvent e) { outbox.enqueue(new AnalyticsOutbox.Entry(e.eventId(),"DOWNLOAD",e.occurredAt(),e.ownerId(),e.linkId(),e.fileId())); }
    @TransactionalEventListener(phase=TransactionPhase.AFTER_COMMIT)
    public void clicked(ShortUrlClickEvent e) { retry(e.eventId()); }
    @TransactionalEventListener(phase=TransactionPhase.AFTER_COMMIT)
    public void downloaded(ShareDownloadEvent e) { retry(e.eventId()); }
    public void retry(UUID id) {
        try { delivery.deliver(id); }
        catch(RuntimeException failed) { log.warn("Analytics delivery deferred; the durable queue will retry."); }
    }
}
