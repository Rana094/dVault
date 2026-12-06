package com.dvault.analytics;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AnalyticsUsageRepository {
    public record Usage(long files,long usedBytes,long shortLinks,long shares) {}
    private final JdbcTemplate jdbc;
    public AnalyticsUsageRepository(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public Usage usage(Long owner) {
        return jdbc.queryForObject("""
            SELECT (SELECT count(*) FROM files WHERE owner_id=?) files,
                   (SELECT coalesce(sum(size_bytes),0) FROM files WHERE owner_id=?) used_bytes,
                   (SELECT count(*) FROM short_urls WHERE owner_id=?) short_links,
                   (SELECT count(*) FROM share_links WHERE owner_id=?) shares
            """,(rs,row)->new Usage(rs.getLong("files"),rs.getLong("used_bytes"),rs.getLong("short_links"),rs.getLong("shares")),owner,owner,owner,owner);
    }
}
