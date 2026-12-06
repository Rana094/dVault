package com.dvault.vault;

import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FilePermissionRepository extends JpaRepository<FilePermission, Long> {
    List<FilePermission> findByFileIdOrderByIdAsc(Long fileId);

    Optional<FilePermission> findByFileIdAndGranteeId(Long fileId, Long granteeId);

    boolean existsByFileIdAndGranteeId(Long fileId, Long granteeId);

    Page<FilePermission> findByGranteeIdOrderByIdDesc(Long granteeId, Pageable pageable);
}
