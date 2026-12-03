package com.dvault.vault;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface VaultFolderRepository extends JpaRepository<VaultFolder, Long> {
    List<VaultFolder> findByOwnerIdAndParentIdOrderByNameAscIdAsc(Long ownerId, Long parentId);

    Optional<VaultFolder> findByIdAndOwnerId(Long id, Long ownerId);

    boolean existsByParentId(Long parentId);

    boolean existsByOwnerIdAndParentIdAndNameIgnoreCase(Long ownerId, Long parentId, String name);
}
