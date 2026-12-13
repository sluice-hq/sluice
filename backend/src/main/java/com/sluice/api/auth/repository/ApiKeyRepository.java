package com.sluice.api.auth.repository;

import com.sluice.api.auth.domain.ApiKey;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
import java.util.UUID;
import java.util.List;
import java.time.Instant;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface ApiKeyRepository extends JpaRepository<ApiKey, UUID> {
    Optional<ApiKey> findByKeyHashAndRevokedAtIsNull(String keyHash);

    /** Exactly what API key authentication needs per request, in one round trip. */
    interface AuthenticationSnapshot {
        UUID getId();
        UUID getProjectId();
        Instant getLastUsedAt();
        /** True when an owner of the key's project has not verified their email address. */
        boolean getOwnerUnverified();
    }

    /**
     * The active key for a hash, with whether its project has an owner who never verified their email. Keys carry
     * no creator, so the project's OWNER membership is the accountable identity. Evaluated on every call, so a
     * revocation or a later verification takes effect on the next request.
     */
    @Query("""
            select k.id as id, k.projectId as projectId, k.lastUsedAt as lastUsedAt,
                   case when exists (select 1 from ProjectMember m join User u on u.id = m.userId
                                     where m.projectId = k.projectId and m.role = 'OWNER' and u.verifiedAt is null)
                        then true else false end as ownerUnverified
            from ApiKey k where k.keyHash = :keyHash and k.revokedAt is null
            """)
    Optional<AuthenticationSnapshot> findActiveForAuthentication(@Param("keyHash") String keyHash);

    List<ApiKey> findByProjectId(UUID projectId);
    List<ApiKey> findByProjectIdOrderByCreatedAtDesc(UUID projectId);

    @Modifying
    @Transactional
    @Query("update ApiKey key set key.lastUsedAt = :now where key.id = :id and (key.lastUsedAt is null or key.lastUsedAt < :cutoff)")
    int updateLastUsedAtIfStale(UUID id, Instant now, Instant cutoff);
}
