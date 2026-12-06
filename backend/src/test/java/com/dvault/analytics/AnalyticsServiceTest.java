package com.dvault.analytics;

import com.dvault.sharing.ShareDownloadEvent;
import com.dvault.shortener.ShortUrlClickEvent;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AnalyticsServiceTest {
    @Test void typedObserversCaptureOnlyIdentifiersWithOriginalTimeAndEventId() {
        var outbox=mock(AnalyticsOutbox.class); var delivery=mock(AnalyticsDelivery.class);
        var observer=new AnalyticsObserver(outbox,delivery); var id=UUID.randomUUID(); var now=Instant.now();
        observer.capture(new ShortUrlClickEvent(id,now,1L,2L));
        verify(outbox).enqueue(new AnalyticsOutbox.Entry(id,"CLICK",now,1L,2L,null));
        var downloadId=UUID.randomUUID();
        observer.capture(new ShareDownloadEvent(downloadId,now,1L,3L,4L));
        verify(outbox).enqueue(new AnalyticsOutbox.Entry(downloadId,"DOWNLOAD",now,1L,3L,4L));
        verifyNoInteractions(delivery);
    }
    @Test void postCommitFailureDoesNotEscapeAndRecoveryRetriesPendingIds() {
        var outbox=mock(AnalyticsOutbox.class); var delivery=mock(AnalyticsDelivery.class);
        var observer=new AnalyticsObserver(outbox,delivery); var id=UUID.randomUUID();
        doThrow(new IllegalStateException("database unavailable")).doNothing().when(delivery).deliver(id);
        assertDoesNotThrow(()->observer.clicked(new ShortUrlClickEvent(id,Instant.now(),1L,2L)));
        when(outbox.pending()).thenReturn(List.of(id));
        new AnalyticsRecovery(outbox,observer).recover();
        verify(delivery,times(2)).deliver(id); verify(outbox,never()).recordAndRemove(any());
    }
    @Test void summaryUsesOnlyTheAuthenticatedOwnerAcrossAllQueries() {
        var clicks=mock(ClickLogRepository.class); var downloads=mock(DownloadLogRepository.class);
        var outbox=mock(AnalyticsOutbox.class); var usage=mock(AnalyticsUsageRepository.class);
        when(clicks.countByOwnerId(7L)).thenReturn(2L);when(downloads.countByOwnerId(7L)).thenReturn(3L);
        when(outbox.pendingCount(7L)).thenReturn(1L);when(usage.usage(7L)).thenReturn(new AnalyticsUsageRepository.Usage(4,100,5,6));
        assertEquals(new AnalyticsService.Summary(2,3,1,4,100,5,6),new AnalyticsService(clicks,downloads,outbox,usage).summary(7L));
        verify(clicks).countByOwnerId(7L); verify(downloads).countByOwnerId(7L); verify(outbox).pendingCount(7L); verify(usage).usage(7L);
    }
}
