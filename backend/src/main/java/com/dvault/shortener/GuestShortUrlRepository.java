package com.dvault.shortener;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GuestShortUrlRepository extends JpaRepository<GuestShortUrl, Long> {
    boolean existsByAlias(String alias);

    Optional<GuestShortUrl> findByAlias(String alias);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from GuestShortUrl g where g.alias = :alias")
    Optional<GuestShortUrl> lockByAlias(@Param("alias") String alias);

    List<GuestShortUrl> findTop100ByExpiresAtLessThanEqualOrderByExpiresAtAsc(Instant cutoff);

    @Modifying
    @Query("delete from GuestShortUrl g where g.id = :id")
    int deleteRowById(@Param("id") Long id);
}
