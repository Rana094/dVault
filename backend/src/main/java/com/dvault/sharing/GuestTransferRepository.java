package com.dvault.sharing;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GuestTransferRepository extends JpaRepository<GuestTransfer, Long> {
    Optional<GuestTransfer> findByTokenHash(String tokenHash);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from GuestTransfer g where g.tokenHash = :hash")
    Optional<GuestTransfer> lockByTokenHash(@Param("hash") String hash);

    List<GuestTransfer> findTop100ByExpiresAtLessThanEqualOrderByExpiresAtAsc(Instant cutoff);

    @Modifying
    @Query("delete from GuestTransfer g where g.id = :id")
    int deleteRowById(@Param("id") Long id);
}
