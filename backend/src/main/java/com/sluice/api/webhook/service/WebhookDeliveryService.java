package com.sluice.api.webhook.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sluice.api.outbox.domain.OutboxEvent;
import com.sluice.api.observability.SluiceMetrics;
import com.sluice.api.runtime.ConditionalOnApiRuntime;
import com.sluice.api.webhook.crypto.WebhookSecretCipher;
import com.sluice.api.webhook.crypto.WebhookSecretException;
import com.sluice.api.webhook.domain.*;
import com.sluice.api.webhook.repository.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Delivers signed terminal webhooks without holding a database transaction across outbound HTTP.
 *
 * <p>Each pass has three phases. <b>Claim</b> (short transaction) locks due rows, increments the attempt counter
 * and pushes {@code next_attempt_at} out by a lease so no other instance sees them as due. <b>Send</b> runs with no
 * transaction and no row lock. <b>Record</b> (short transaction per delivery) re-locks the row and applies the
 * result only when the row is still the claimed attempt. If the process dies between claim and record, the row
 * stays {@code PENDING} and is claimed again once the lease expires, which gives at-least-once delivery under a
 * stable {@code X-Sluice-Event-Id}.
 *
 * <p>The claim and record transactions are programmatic ({@link TransactionTemplate}) rather than
 * {@code @Transactional}, because annotated methods invoked from inside this class bypass the Spring proxy and
 * would silently run without a transaction.
 */
@Service
@ConditionalOnApiRuntime
public class WebhookDeliveryService {
    private static final Logger log = LoggerFactory.getLogger(WebhookDeliveryService.class);
    private static final int MAX_ATTEMPTS_LIMIT = 25;
    private static final long MAX_BACKOFF_LIMIT_SECONDS = 86_400;
    private static final int MAX_BACKOFF_SHIFT = 30;

    private enum Result { DELIVERED, RETRY, FAILED }

    /** Immutable view of a claimed row; nothing here is a managed entity, so it is safe to use outside a transaction. */
    private record Claim(UUID deliveryId, int attempt, UUID endpointId, UUID projectId, UUID eventId, String payload) {}

    private record Outcome(Result result, Integer responseStatus, String error, Instant started, Instant completed) {}

    private final WebhookDeliveryRepository deliveries;
    private final WebhookDeliveryAttemptRepository attempts;
    private final WebhookEndpointRepository endpoints;
    private final WebhookTargetValidator targets;
    private final WebhookSigner signer;
    private final WebhookSecretCipher secrets;
    private final WebhookSender sender;
    private final ObjectMapper objectMapper;
    private final SluiceMetrics metrics;
    private final TransactionTemplate transaction;
    private final int batchSize;
    private final int maxAttempts;
    private final Duration lease;
    private final Duration initialBackoff;
    private final Duration maxBackoff;

    /**
     * The lease must outlast the slowest realistic stretch between claiming a row and finishing its send. Sends within
     * a batch are serial, so that is roughly {@code batchSize} times one send's worst case (about 5 seconds of
     * request timeout plus target resolution and secret unwrap). Raise {@code lease-seconds} if either grows.
     */
    public WebhookDeliveryService(WebhookDeliveryRepository deliveries,
                                  WebhookDeliveryAttemptRepository attempts,
                                  WebhookEndpointRepository endpoints, WebhookTargetValidator targets,
                                  WebhookSigner signer, WebhookSecretCipher secrets,
                                  WebhookSender sender, ObjectMapper objectMapper,
                                  SluiceMetrics metrics, PlatformTransactionManager transactions,
                                  @org.springframework.beans.factory.annotation.Value("${sluice.webhooks.batch-size:20}") int batchSize,
                                  @org.springframework.beans.factory.annotation.Value("${sluice.webhooks.max-attempts:12}") int maxAttempts,
                                  @org.springframework.beans.factory.annotation.Value("${sluice.webhooks.lease-seconds:300}") long leaseSeconds,
                                  @org.springframework.beans.factory.annotation.Value("${sluice.webhooks.retry.initial-backoff-seconds:30}") long initialBackoffSeconds,
                                  @org.springframework.beans.factory.annotation.Value("${sluice.webhooks.retry.max-backoff-seconds:3600}") long maxBackoffSeconds) {
        this.deliveries=deliveries; this.attempts=attempts; this.endpoints=endpoints; this.targets=targets;
        this.signer=signer; this.secrets=secrets; this.sender=sender; this.objectMapper=objectMapper;
        this.metrics=metrics; this.transaction=new TransactionTemplate(transactions);
        this.batchSize=Math.max(1, Math.min(100, batchSize));
        this.maxAttempts=Math.max(1, Math.min(MAX_ATTEMPTS_LIMIT, maxAttempts));
        this.lease=Duration.ofSeconds(Math.max(1, Math.min(3600, leaseSeconds)));
        long initial = Math.max(1, Math.min(MAX_BACKOFF_LIMIT_SECONDS, initialBackoffSeconds));
        this.initialBackoff=Duration.ofSeconds(initial);
        this.maxBackoff=Duration.ofSeconds(Math.max(initial, Math.min(MAX_BACKOFF_LIMIT_SECONDS, maxBackoffSeconds)));
    }

    @Transactional
    public void enqueue(OutboxEvent event) throws Exception {
        if (deliveries.existsByEventId(event.getId())) return;
        JsonNode payload = objectMapper.readTree(event.getPayload());
        UUID endpointId = UUID.fromString(payload.path("webhookEndpointId").asText());
        WebhookEndpoint endpoint = endpoints.findByIdAndProjectId(endpointId, event.getProjectId())
                .orElseThrow(() -> new IllegalStateException("Webhook endpoint no longer exists"));
        deliveries.save(new WebhookDelivery(UUID.randomUUID(), event.getId(), endpoint.getId(), event.getProjectId(),
                event.getAggregateId(), event.getEventType(), event.getPayload(), Instant.now()));
    }

    /**
     * Claims and delivers one batch. Deliberately not {@code @Transactional}: it must not be called from inside a
     * transaction, or the claim would not be committed before the outbound HTTP calls begin.
     *
     * @return the number of rows claimed (including any failed outright without a send)
     */
    public int deliverBatch() {
        List<Claim> claims = claimBatch();
        for (Claim claim : claims) {
            Outcome outcome = send(claim);
            try {
                record(claim, outcome);
            } catch (RuntimeException exception) {
                // The lease runs out, the row is claimed again, and the receiver dedupes on X-Sluice-Event-Id.
                log.warn("Webhook delivery {} attempt {} result could not be recorded; it will be retried after its lease",
                        claim.deliveryId(), claim.attempt(), exception);
            }
        }
        return claims.size();
    }

    /** Delay before the attempt that follows failed attempt {@code attempt}: initial * 2^(attempt-1), capped. */
    Duration backoffFor(int attempt) {
        int shift = Math.min(Math.max(attempt - 1, 0), MAX_BACKOFF_SHIFT);
        long seconds = Math.min(maxBackoff.getSeconds(), initialBackoff.getSeconds() << shift);
        return Duration.ofSeconds(seconds);
    }

    /** Phase 1: short transaction. Increments attempts and leases every claimed row. */
    private List<Claim> claimBatch() {
        List<Claim> claims = transaction.execute(status -> {
            List<Claim> claimed = new ArrayList<>();
            for (WebhookDelivery delivery : deliveries.lockNextBatch(batchSize)) {
                if (delivery.getAttemptCount() >= maxAttempts) {
                    // Every permitted attempt was already claimed and none was recorded, so the process died
                    // mid-send. Stop here instead of looping on a delivery that may be what is crashing it.
                    delivery.fail("webhook_attempts_exhausted");
                    deliveries.save(delivery);
                    metrics.webhookDelivery("failed", null, 0L);
                    continue;
                }
                int attempt = delivery.beginAttempt();
                delivery.leaseUntil(Instant.now().plus(lease));
                deliveries.save(delivery);
                claimed.add(new Claim(delivery.getId(), attempt, delivery.getEndpointId(), delivery.getProjectId(),
                        delivery.getEventId(), delivery.getPayload()));
            }
            return claimed;
        });
        return claims == null ? List.of() : List.copyOf(claims);
    }

    /** Phase 2: no transaction and no row lock is held while this runs. */
    private Outcome send(Claim claim) {
        Instant started = Instant.now();
        Integer response = null;
        Result result;
        String error = null;
        try {
            WebhookEndpoint endpoint = endpoints.findByIdAndProjectId(claim.endpointId(), claim.projectId())
                    .orElseThrow(() -> new IllegalStateException("Webhook endpoint no longer exists"));
            URI target = targets.validate(endpoint.getCallbackUrl());
            long timestamp = Instant.now().getEpochSecond();
            byte[] signingSecret = signingSecret(endpoint);
            Map<String, String> headers;
            try {
                headers = Map.of(
                        "X-Sluice-Event-Id", claim.eventId().toString(),
                        "X-Sluice-Timestamp", Long.toString(timestamp),
                        "X-Sluice-Signature", signer.sign(signingSecret, timestamp, claim.payload()));
            } finally {
                Arrays.fill(signingSecret, (byte) 0);
            }
            response = sender.send(target, claim.payload(), headers);
            if (response >= 200 && response < 300) {
                result = Result.DELIVERED;
            } else if (isTransient(response) && claim.attempt() < maxAttempts) {
                error = "transient_http_status"; result = Result.RETRY;
            } else {
                error = "webhook_rejected"; result = Result.FAILED;
            }
        } catch (Exception exception) {
            error = exception instanceof IllegalArgumentException ? "unsafe_webhook_target"
                    : exception instanceof WebhookSecretException ? "webhook_secret_unavailable"
                    : "webhook_transport_error";
            result = !(exception instanceof IllegalArgumentException) && claim.attempt() < maxAttempts
                    ? Result.RETRY : Result.FAILED;
        }
        return new Outcome(result, response, error, started, Instant.now());
    }

    /**
     * Phase 3: short transaction per delivery. The result is applied only to the exact attempt that was claimed;
     * if the lease expired and another pass took the row over, that pass owns the outcome and this one is dropped.
     */
    private void record(Claim claim, Outcome outcome) {
        transaction.executeWithoutResult(status -> {
            WebhookDelivery delivery = deliveries.findByIdForUpdate(claim.deliveryId()).orElse(null);
            if (delivery == null || !"PENDING".equals(delivery.getStatus())
                    || delivery.getAttemptCount() != claim.attempt()) {
                log.debug("Discarding stale webhook result for delivery {} attempt {}",
                        claim.deliveryId(), claim.attempt());
                return;
            }
            switch (outcome.result()) {
                case DELIVERED -> delivery.delivered();
                case RETRY -> delivery.retry(outcome.error(), backoffFor(claim.attempt()));
                case FAILED -> delivery.fail(outcome.error());
            }
            deliveries.save(delivery);
            attempts.save(new WebhookDeliveryAttempt(UUID.randomUUID(), delivery.getId(), claim.attempt(),
                    outcome.started(), outcome.completed(), outcome.responseStatus(), outcome.result().name(),
                    outcome.error()));
            metrics.webhookDelivery(outcome.result().name().toLowerCase(Locale.ROOT), outcome.responseStatus(),
                    Duration.between(outcome.started(), outcome.completed()).toNanos());
        });
    }

    private boolean isTransient(int status) {
        return status == 408 || status == 425 || status == 429 || status >= 500;
    }

    private byte[] signingSecret(WebhookEndpoint endpoint) {
        if (endpoint.hasProtectedSecret()) {
            return secrets.decrypt(endpoint.getProjectId(), endpoint.getId(), endpoint.getEncryptionVersion(),
                    endpoint.getSecretCiphertext(), endpoint.getSecretNonce(), endpoint.getWrappedDataKey(),
                    endpoint.getWrappingKeyId());
        }
        try {
            byte[] legacy = java.util.Base64.getDecoder().decode(endpoint.getLegacySecretForMigration());
            if (legacy.length != 32) throw new IllegalArgumentException("Unexpected legacy secret length");
            return legacy;
        } catch (IllegalArgumentException exception) {
            throw new WebhookSecretException("Webhook signing secret is unavailable", exception);
        }
    }

    @Transactional(readOnly = true)
    public List<WebhookDelivery> list(UUID endpointId, UUID projectId) {
        return deliveries.findByEndpointIdAndProjectIdOrderByCreatedAtDesc(endpointId, projectId);
    }

    @Transactional(readOnly = true)
    public List<WebhookDeliveryAttempt> attempts(UUID deliveryId) {
        return attempts.findByDeliveryIdOrderByAttemptNumberAsc(deliveryId);
    }
}
