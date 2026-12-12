package com.sluice.api.auth.repository;

import com.sluice.api.auth.domain.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {
    Optional<User> findByEmail(String email);
    Optional<User> findByEmailIgnoreCase(String email);

    /** Exactly what the JWT filter needs per request, in one round trip. */
    interface AuthSnapshot {
        long getSessionVersion();
        java.time.Instant getVerifiedAt();
        boolean getMember();
    }

    /** {@code member} is true only when the user belongs to {@code projectId}; a null project is never a member. */
    @Query("""
            select u.sessionVersion as sessionVersion, u.verifiedAt as verifiedAt,
                   case when exists (select 1 from ProjectMember m where m.userId = u.id and m.projectId = :projectId)
                        then true else false end as member
            from User u where u.id = :userId
            """)
    Optional<AuthSnapshot> findAuthSnapshot(@Param("userId") UUID userId, @Param("projectId") UUID projectId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<User> findForAuthenticationByEmailIgnoreCase(String email);

    // Serializes token replacement while remaining compatible with request-inbox FK inserts.
    @Query(value = "SELECT * FROM users WHERE id = :id FOR NO KEY UPDATE", nativeQuery = true)
    Optional<User> findForEmailPreparation(@Param("id") UUID id);
}
