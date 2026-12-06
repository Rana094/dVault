package com.dvault.sharing;
import java.time.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class RedemptionRateLimiterTest {
    static class MutableClock extends Clock {
        long now; public ZoneId getZone(){return ZoneOffset.UTC;} public Clock withZone(ZoneId zone){return this;} public Instant instant(){return Instant.ofEpochMilli(now);}
    }
    @Test void boundsAttemptsSeparatelyPerAddressAndResetsWindow() {
        var clock=new MutableClock();var limiter=new RedemptionRateLimiter(2,clock);
        limiter.check("a");limiter.check("a");
        assertEquals(429,assertThrows(ShareException.class,()->limiter.check("a")).status);
        assertDoesNotThrow(()->limiter.check("b"));
        clock.now=60000;assertDoesNotThrow(()->limiter.check("a"));
    }
}
