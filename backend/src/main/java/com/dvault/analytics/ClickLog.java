package com.dvault.analytics;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity @Table(name="click_logs")
public class ClickLog {
    @Id @Column(name="event_id") private UUID eventId;
    @Column(name="owner_id",nullable=false) private Long ownerId;
    @Column(name="short_url_id",nullable=false) private Long shortUrlId;
    @Column(name="created_at",nullable=false) private Instant occurredAt;
    protected ClickLog() {}
}
