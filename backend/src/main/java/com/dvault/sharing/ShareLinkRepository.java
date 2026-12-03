package com.dvault.sharing;
import java.util.Optional;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.JpaRepository;
public interface ShareLinkRepository extends JpaRepository<ShareLink,Long> {
    Optional<ShareLink> findByIdAndOwnerId(Long id,Long ownerId);
    Page<ShareLink> findByOwnerId(Long ownerId,Pageable page);
}
