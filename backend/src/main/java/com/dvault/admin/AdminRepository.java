package com.dvault.admin;

import com.dvault.user.UserAccount;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface AdminRepository extends JpaRepository<UserAccount, Long> {
    long countByStatus(UserAccount.Status status);
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update UserAccount u set u.status = :status where u.id = :id")
    int setStatus(@Param("id") Long id, @Param("status") UserAccount.Status status);
    @Query(value = "select count(*) from files", nativeQuery = true) long fileCount();
    @Query(value = "select coalesce(sum(size_bytes),0) from files", nativeQuery = true) long usedBytes();
}
