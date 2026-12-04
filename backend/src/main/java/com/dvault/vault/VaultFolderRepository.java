package com.dvault.vault;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface VaultFolderRepository extends JpaRepository<VaultFolder, Long> {
    @Query("select f from VaultFolder f where f.owner.id = :ownerId and ((:parentId is null and f.parent is null) or f.parent.id = :parentId) order by f.name asc, f.id asc")
    List<VaultFolder> findByOwnerIdAndParentIdOrderByNameAscIdAsc(@Param("ownerId") Long ownerId, @Param("parentId") Long parentId);

    Optional<VaultFolder> findByIdAndOwnerId(Long id, Long ownerId);

    @Query("select count(f) > 0 from VaultFolder f where f.parent.id = :parentId")
    boolean existsByParentId(@Param("parentId") Long parentId);

    @Query("select count(f) > 0 from VaultFolder f where f.owner.id = :ownerId and ((:parentId is null and f.parent is null) or f.parent.id = :parentId) and lower(f.name) = lower(:name)")
    boolean existsByOwnerIdAndParentIdAndNameIgnoreCase(@Param("ownerId") Long ownerId, @Param("parentId") Long parentId, @Param("name") String name);
}
