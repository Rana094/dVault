package com.dvault.analytics;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity @Table(name="download_logs")
public class DownloadLog {
    @Id @Column(name="event_id") private UUID eventId;
    @Column(name="owner_id",nullable=false) private Long ownerId;
    @Column(name="share_id",nullable=false) private Long shareId;
    @Column(name="file_id",nullable=false) private Long fileId;
    @Column(name="created_at",nullable=false) private Instant occurredAt;
    protected DownloadLog() {}
}
