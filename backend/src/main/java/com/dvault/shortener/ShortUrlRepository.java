package com.dvault.shortener;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ShortUrlRepository extends JpaRepository<ShortUrl, Long> {
    Optional<ShortUrl> findByAlias(String alias);
    boolean existsByAlias(String alias);
    Optional<ShortUrl> findByIdAndOwnerId(Long id, Long ownerId);
    Page<ShortUrl> findByOwnerId(Long ownerId, Pageable pageable);
    Optional<ShortUrl> findFirstByOwnerIdAndShareIdOrderByIdDesc(Long ownerId, Long shareId);
    List<ShortUrl> findByOwnerIdAndShareIdInOrderByIdDesc(Long ownerId, Collection<Long> shareIds);
}
