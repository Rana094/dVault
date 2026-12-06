package com.dvault.sharing;
import java.util.Optional;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.JpaRepository;
public interface ShareLinkRepository extends JpaRepository<ShareLink,Long> {
    Optional<ShareLink> findByIdAndOwnerId(Long id,Long ownerId);
    Optional<ShareLink> findByTokenHash(String hash);
    Optional<ShareLink> findByCodeHash(String hash);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select s from ShareLink s where s.tokenHash = :hash")
    Optional<ShareLink> lockByTokenHash(@org.springframework.data.repository.query.Param("hash") String hash);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select s from ShareLink s where s.codeHash = :hash")
    Optional<ShareLink> lockByCodeHash(@org.springframework.data.repository.query.Param("hash") String hash);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select s from ShareLink s where s.id = :id and s.ownerId = :owner")
    Optional<ShareLink> lockOwned(@org.springframework.data.repository.query.Param("id") Long id,@org.springframework.data.repository.query.Param("owner") Long owner);
    Page<ShareLink> findByOwnerId(Long ownerId,Pageable page);
}
