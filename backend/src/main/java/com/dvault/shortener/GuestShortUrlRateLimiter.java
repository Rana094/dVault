package com.dvault.shortener;

import java.time.Clock;
import java.util.HashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class GuestShortUrlRateLimiter {
    private record Window(long started, int count) {}

    private final Map<String, Window> attempts = new HashMap<>();
    private final int limit;
    private final long windowMillis;
    private final Clock clock;

    @Autowired
    public GuestShortUrlRateLimiter(@Value("${dvault.guest.url-attempts-per-minute:20}") int limit) {
        this(limit, Clock.systemUTC());
    }

    GuestShortUrlRateLimiter(int limit, Clock clock) {
        this.limit = Math.max(1, limit);
        this.clock = clock;
        this.windowMillis = 60_000L;
    }

    public synchronized void check(String address) {
        long now = clock.millis();
        attempts.entrySet().removeIf(entry -> now - entry.getValue().started() >= windowMillis);
        String key = address == null ? "unknown" : address;
        var window = attempts.get(key);
        if ((window == null && attempts.size() >= 10_000) || (window != null && window.count() >= limit)) {
            throw new ShortUrlException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED",
                    "Too many short link attempts. Wait a minute before trying again.");
        }
        attempts.put(key, window == null ? new Window(now, 1) : new Window(window.started(), window.count() + 1));
    }
}
