package com.dvault.sharing;
import java.time.Instant;
import java.util.UUID;
// An authorized reserved attempt, including failed storage reads/streams. R6 consumes AFTER_COMMIT.
public record ShareDownloadEvent(UUID eventId, Instant occurredAt, Long ownerId, Long linkId, Long fileId) {}
