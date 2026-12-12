package com.sluice.api.webhook.repository;

import com.sluice.api.webhook.domain.WebhookDelivery;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WebhookDeliveryRepository extends JpaRepository<WebhookDelivery, UUID> {
    boolean existsByEventId(UUID eventId);
    long countByStatus(String status);
    List<WebhookDelivery> findByEndpointIdAndProjectIdOrderByCreatedAtDesc(UUID endpointId, UUID projectId);

    /** Due means PENDING with an elapsed {@code next_attempt_at}; a leased row has a future one and is skipped. */
    @Query(value = """
            SELECT * FROM webhook_deliveries
            WHERE status = 'PENDING' AND next_attempt_at <= CURRENT_TIMESTAMP
            ORDER BY created_at
            LIMIT :batchSize
            FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    List<WebhookDelivery> lockNextBatch(@Param("batchSize") int batchSize);

    /** Row lock for the short transaction that records the outcome of one send. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from WebhookDelivery d where d.id = :id")
    Optional<WebhookDelivery> findByIdForUpdate(@Param("id") UUID id);
}
