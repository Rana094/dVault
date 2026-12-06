package com.dvault.shortener;

import java.time.Instant;
import java.util.Optional;
import com.dvault.user.UserAccount;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RedirectServiceTest {
    final ShortUrlRepository urls = mock(ShortUrlRepository.class);
    final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    final RedirectService service = new RedirectService(urls, events);
    ShortUrl link(String target, Instant expiry, boolean active) {
        var link = mock(ShortUrl.class);
        when(link.getTargetUrl()).thenReturn(target); when(link.getExpiresAt()).thenReturn(expiry);
        when(link.isActive()).thenReturn(active); when(link.getId()).thenReturn(7L); when(link.getOwnerAccountId()).thenReturn(2L);
        when(urls.findByAlias("demo")).thenReturn(Optional.of(link)); return link;
    }
    @Test void acceptsHttpTargetAndPublishesOnlyIdentifiers() {
        link("https://example.org/a?q=1#part", null, true);
        assertEquals("https://example.org/a?q=1#part", service.resolve("demo").toString());
        verify(events).publishEvent(argThat((Object event) -> event instanceof ShortUrlClickEvent click
            && click.linkId() == 7L && click.ownerId() == 2L && click.eventId() != null && click.occurredAt() != null));
    }
    @Test void expiredAndInactiveLinksNeverPublish() {
        link("https://example.org", Instant.now().minusSeconds(1), true);
        assertThrows(ShortUrlException.class, () -> service.resolve("demo"));
        link("https://example.org", null, false);
        assertThrows(ShortUrlException.class, () -> service.resolve("demo"));
        verifyNoInteractions(events);
    }
    @Test void unsafeStoredDestinationsNeverPublish() {
        for (String target : new String[]{"javascript:alert(1)", "https://user:pass@example.org", "https://example.org/\r\nX:bad", "https://example.org:99999"}) {
            link(target, null, true);
            assertThrows(ShortUrlException.class, () -> service.resolve("demo"));
        }
        verifyNoInteractions(events);
    }
    @Test void missingAndInvalidAliasesDoNotPublish() {
        when(urls.findByAlias("demo")).thenReturn(Optional.empty());
        assertThrows(ShortUrlException.class, () -> service.resolve("demo"));
        assertThrows(ShortUrlException.class, () -> service.resolve("INVALID"));
        verifyNoInteractions(events);
    }
}
