package com.dvault.sharing;

import java.time.Clock;
import java.util.HashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

// Bounded, per-instance fixed-window limiter. Use a shared edge limiter before scaling replicas.
@Component
public class RedemptionRateLimiter {
    private record Window(long started, int count) {}
    private final Map<String,Window> attempts=new HashMap<>();
    private final int limit; private final long windowMillis; private final Clock clock;
    @org.springframework.beans.factory.annotation.Autowired
    public RedemptionRateLimiter(@Value("${dvault.sharing.attempts-per-minute:20}") int limit) { this(limit,Clock.systemUTC()); }
    RedemptionRateLimiter(int limit,Clock clock) { this.limit=Math.max(1,limit); this.clock=clock; this.windowMillis=60000; }
    public synchronized void check(String address) {
        long now=clock.millis();
        attempts.entrySet().removeIf(entry -> now-entry.getValue().started()>=windowMillis);
        String key=address==null?"unknown":address;
        var window=attempts.get(key);
        if ((window==null && attempts.size()>=10000) || (window!=null && window.count()>=limit))
            throw new ShareException(429,"RATE_LIMITED","Too many share attempts. Try again later.");
        attempts.put(key,window==null?new Window(now,1):new Window(window.started(),window.count()+1));
    }
}
