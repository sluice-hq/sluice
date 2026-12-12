package com.sluice.api.webhook.service;

import com.sluice.api.support.SluiceIntegrationTest;
import com.sluice.api.webhook.crypto.WebhookSecretCipher;
import com.sluice.api.webhook.domain.WebhookEndpoint;
import com.sluice.api.webhook.repository.WebhookEndpointRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URI;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SluiceIntegrationTest
@TestPropertySource(properties = "sluice.runtime.mode=api")
class WebhookDeliveryIntegrationTest {
    private static final String PAYLOAD = "{\"status\":\"COMPLETED\"}";
    private static final String CALLBACK_URL = "https://203.0.113.10/run";

    @MockitoBean private WebhookSender sender;
    @Autowired private WebhookDeliveryService service;
    @Autowired private WebhookEndpointRepository endpoints;
    @Autowired private WebhookSecretCipher secrets;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private PlatformTransactionManager transactions;

    private final ExecutorService executor = Executors.newFixedThreadPool(2);
    private UUID projectId;
    private UUID eventId;
    private UUID deliveryId;

    @BeforeEach
    void insertPendingDelivery() {
        projectId = UUID.randomUUID();
        eventId = UUID.randomUUID();
        deliveryId = UUID.randomUUID();
        UUID endpointId = UUID.randomUUID();
        UUID assetId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        Timestamp now = Timestamp.from(Instant.now());
        jdbc.update("insert into projects (id, name, created_at) values (?, ?, ?)",
                projectId, "Webhook delivery", now);
        jdbc.update("insert into assets (id, filename, size, content_type, storage_url, upload_status, project_id, "
                        + "created_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
                assetId, "input.png", 1L, "image/png", "blob-url", "COMPLETED", projectId, now);
        jdbc.update("insert into jobs (id, asset_id, status, created_at, updated_at, project_id, queued_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?)",
                jobId, assetId, "COMPLETED", now, now, projectId, now);
        endpoints.saveAndFlush(new WebhookEndpoint(endpointId, projectId, CALLBACK_URL,
                secrets.encrypt(projectId, endpointId, new byte[32]), Instant.now()));
        jdbc.update("insert into webhook_deliveries (id, event_id, endpoint_id, project_id, job_id, event_type, "
                        + "payload, status, attempt_count, next_attempt_at, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?)",
                deliveryId, eventId, endpointId, projectId, jobId, "run.completed", PAYLOAD,
                Timestamp.from(Instant.now().minusSeconds(1)), now);
    }

    @AfterEach
    void removeFixtures() {
        executor.shutdownNow();
        jdbc.update("delete from projects where id = ?", projectId);
    }

    @Test
    void rowIsNeitherLockedNorDueWhileTheOutboundSendIsInProgress() throws Exception {
        CountDownLatch inSend = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        when(sender.send(any(), anyString(), anyMap())).thenAnswer(invocation -> {
            inSend.countDown();
            if (!release.await(30, TimeUnit.SECONDS)) throw new IllegalStateException("send was never released");
            return 200;
        });

        Future<Integer> pass = executor.submit(service::deliverBatch);
        try {
            assertTrue(inSend.await(30, TimeUnit.SECONDS), "the send never started");

            // The claim is committed and visible to other sessions, with a lease on next_attempt_at.
            assertEquals("PENDING", status());
            assertEquals(1, attemptCount());
            assertTrue(nextAttemptAt().isAfter(Instant.now().plusSeconds(100)), "lease should be about 300s");

            // No row lock is held across the HTTP call: NOWAIT fails immediately if another session holds one.
            UUID locked = new TransactionTemplate(transactions).execute(status -> jdbc.queryForObject(
                    "select id from webhook_deliveries where id = ? for update nowait", UUID.class, deliveryId));
            assertEquals(deliveryId, locked);

            // The lease hides the row from other passes, so it cannot be sent twice concurrently.
            assertEquals(0, service.deliverBatch());
            verify(sender, times(1)).send(any(), anyString(), anyMap());
        } finally {
            release.countDown();
        }

        assertEquals(1, pass.get(30, TimeUnit.SECONDS));
        assertEquals("DELIVERED", status());
    }

    @Test
    @SuppressWarnings("unchecked")
    void transientFailureSchedulesTheNextAttemptThirtySecondsOut() throws Exception {
        when(sender.send(any(), anyString(), anyMap())).thenReturn(503);

        Instant before = Instant.now();
        assertEquals(1, service.deliverBatch());

        assertEquals("PENDING", status());
        assertEquals(1, attemptCount());
        assertEquals("transient_http_status", jdbc.queryForObject(
                "select last_error from webhook_deliveries where id = ?", String.class, deliveryId));
        Duration untilNextAttempt = Duration.between(before, nextAttemptAt());
        assertTrue(untilNextAttempt.compareTo(Duration.ofSeconds(29)) >= 0
                && untilNextAttempt.compareTo(Duration.ofSeconds(40)) <= 0, "next attempt in " + untilNextAttempt);
        assertEquals(List.of(Map.of("attempt_number", 1, "outcome", "RETRY", "response_status", 503)),
                jdbc.queryForList("select attempt_number, outcome, response_status from webhook_delivery_attempts "
                        + "where delivery_id = ?", deliveryId));

        // Not due again until the backoff elapses.
        assertEquals(0, service.deliverBatch());

        ArgumentCaptor<Map<String, String>> headers = ArgumentCaptor.forClass(Map.class);
        verify(sender).send(eq(URI.create(CALLBACK_URL)), eq(PAYLOAD), headers.capture());
        assertEquals(eventId.toString(), headers.getValue().get("X-Sluice-Event-Id"));
        assertNotNull(headers.getValue().get("X-Sluice-Timestamp"));
        assertNotNull(headers.getValue().get("X-Sluice-Signature"));
    }

    @Test
    void successMarksTheDeliveryDelivered() throws Exception {
        when(sender.send(any(), anyString(), anyMap())).thenReturn(200);

        assertEquals(1, service.deliverBatch());

        assertEquals("DELIVERED", status());
        assertEquals(1, attemptCount());
        assertNotNull(jdbc.queryForObject("select delivered_at from webhook_deliveries where id = ?",
                Timestamp.class, deliveryId));
        assertEquals(List.of(Map.of("attempt_number", 1, "outcome", "DELIVERED", "response_status", 200)),
                jdbc.queryForList("select attempt_number, outcome, response_status from webhook_delivery_attempts "
                        + "where delivery_id = ?", deliveryId));
        assertEquals(0, service.deliverBatch());
    }

    @Test
    void expiredLeaseIsClaimedAgainAndTheStaleResultOfTheFirstSendIsDiscarded() throws Exception {
        CountDownLatch firstInSend = new CountDownLatch(1);
        CountDownLatch releaseFirst = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        when(sender.send(any(), anyString(), anyMap())).thenAnswer(invocation -> {
            if (calls.incrementAndGet() == 1) {
                firstInSend.countDown();
                if (!releaseFirst.await(30, TimeUnit.SECONDS)) throw new IllegalStateException("never released");
                return 200;
            }
            return 503;
        });

        Future<Integer> first = executor.submit(service::deliverBatch);
        try {
            assertTrue(firstInSend.await(30, TimeUnit.SECONDS), "the first send never started");

            // Time passes beyond the lease while the first send is still outstanding; another pass takes over.
            jdbc.update("update webhook_deliveries set next_attempt_at = ? where id = ?",
                    Timestamp.from(Instant.now().minusSeconds(1)), deliveryId);
            assertEquals(1, service.deliverBatch());
            assertEquals("PENDING", status());
            assertEquals(2, attemptCount());
        } finally {
            releaseFirst.countDown();
        }
        assertEquals(1, first.get(30, TimeUnit.SECONDS));

        // The first send's 200 belonged to attempt 1; attempt 2 owns the row, so that result is dropped.
        assertEquals("PENDING", status());
        assertEquals(2, attemptCount());
        Duration untilNextAttempt = Duration.between(Instant.now(), nextAttemptAt());
        assertTrue(untilNextAttempt.compareTo(Duration.ofSeconds(45)) > 0
                && untilNextAttempt.compareTo(Duration.ofSeconds(61)) <= 0, "attempt 2 backs off 60s, got " + untilNextAttempt);
        assertEquals(List.of(Map.of("attempt_number", 2, "outcome", "RETRY", "response_status", 503)),
                jdbc.queryForList("select attempt_number, outcome, response_status from webhook_delivery_attempts "
                        + "where delivery_id = ?", deliveryId));
    }

    private String status() {
        return jdbc.queryForObject("select status from webhook_deliveries where id = ?", String.class, deliveryId);
    }

    private int attemptCount() {
        return jdbc.queryForObject("select attempt_count from webhook_deliveries where id = ?",
                Integer.class, deliveryId);
    }

    private Instant nextAttemptAt() {
        return jdbc.queryForObject("select next_attempt_at from webhook_deliveries where id = ?",
                Timestamp.class, deliveryId).toInstant();
    }
}
