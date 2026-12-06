package com.dvault.analytics;

import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class AnalyticsDelivery {
    private final AnalyticsOutbox outbox;
    public AnalyticsDelivery(AnalyticsOutbox outbox) { this.outbox=outbox; }
    @Transactional(propagation=Propagation.REQUIRES_NEW)
    public void deliver(UUID id) { outbox.find(id).ifPresent(outbox::recordAndRemove); }
}
