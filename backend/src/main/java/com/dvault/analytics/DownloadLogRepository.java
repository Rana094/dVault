package com.dvault.analytics;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DownloadLogRepository extends JpaRepository<DownloadLog,UUID> {
    long countByOwnerId(Long ownerId);
}
