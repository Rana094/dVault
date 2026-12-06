package com.dvault.analytics;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Only identifiers are stored; delivery is independent of file/link lifetime. */
@Repository
public class AnalyticsOutbox {
    public record Entry(UUID id,String kind,Instant occurredAt,Long ownerId,Long linkId,Long fileId) {}
    private final JdbcTemplate jdbc;
    public AnalyticsOutbox(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public void enqueue(Entry e) {
        jdbc.update("""
            INSERT INTO analytics_outbox(event_id,kind,occurred_at,owner_id,link_id,file_id)
            VALUES (?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING
            """,e.id(),e.kind(),Timestamp.from(e.occurredAt()),e.ownerId(),e.linkId(),e.fileId());
    }
    public Optional<Entry> find(UUID id) {
        return jdbc.query("SELECT * FROM analytics_outbox WHERE event_id=?",(rs,row)->new Entry(
            rs.getObject("event_id",UUID.class),rs.getString("kind"),rs.getTimestamp("occurred_at").toInstant(),
            rs.getLong("owner_id"),rs.getLong("link_id"),rs.getObject("file_id",Long.class)),id).stream().findFirst();
    }
    public List<UUID> pending() {
        return jdbc.query("SELECT event_id FROM analytics_outbox ORDER BY occurred_at,event_id LIMIT 100",
            (rs,row)->rs.getObject(1,UUID.class));
    }
    public void recordAndRemove(Entry e) {
        if(e.kind().equals("CLICK")) jdbc.update("""
            INSERT INTO click_logs(event_id,owner_id,short_url_id,created_at) VALUES (?,?,?,?)
            ON CONFLICT(event_id) DO NOTHING
            """,e.id(),e.ownerId(),e.linkId(),Timestamp.from(e.occurredAt()));
        else jdbc.update("""
            INSERT INTO download_logs(event_id,owner_id,share_id,file_id,created_at) VALUES (?,?,?,?,?)
            ON CONFLICT(event_id) DO NOTHING
            """,e.id(),e.ownerId(),e.linkId(),e.fileId(),Timestamp.from(e.occurredAt()));
        jdbc.update("DELETE FROM analytics_outbox WHERE event_id=?",e.id());
    }
    public long pendingCount(Long owner) { return jdbc.queryForObject("SELECT count(*) FROM analytics_outbox WHERE owner_id=?",Long.class,owner); }
}
