package com.dvault.vault;

import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface VaultFileRepository extends JpaRepository<VaultFile, Long> {
    Page<VaultFile> findByOwnerIdOrderByIdDesc(Long ownerId, Pageable pageable);

    Page<VaultFile> findByOwnerIdAndFolderIdOrderByIdDesc(Long ownerId, Long folderId, Pageable pageable);

    Optional<VaultFile> findByIdAndOwnerId(Long id, Long ownerId);

    boolean existsByFolderId(Long folderId);

    @Query("select coalesce(sum(f.sizeBytes), 0) from VaultFile f where f.owner.id = :ownerId")
    long sumSizeBytesByOwnerId(@Param("ownerId") Long ownerId);

    @Query(value = "SELECT id FROM users WHERE id = :ownerId FOR UPDATE", nativeQuery = true)
    Long lockOwnerForQuota(@Param("ownerId") Long ownerId);
}
