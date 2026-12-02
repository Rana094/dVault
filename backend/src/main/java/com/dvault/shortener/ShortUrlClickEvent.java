package com.dvault.shortener;

import java.time.Instant;
import java.util.UUID;

// Analytics consumes this after commit; destinations and credentials never enter events.
public record ShortUrlClickEvent(UUID eventId, Instant occurredAt, Long ownerId, Long linkId) {}
