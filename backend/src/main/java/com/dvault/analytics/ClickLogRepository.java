package com.dvault.analytics;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClickLogRepository extends JpaRepository<ClickLog,UUID> {
    long countByOwnerId(Long ownerId);
}
