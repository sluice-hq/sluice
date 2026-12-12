package com.sluice.api.webhook.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sluice.api.observability.SluiceMetrics;
import com.sluice.api.webhook.crypto.LocalDataKeyWrapper;
import com.sluice.api.webhook.crypto.WebhookSecretCipher;
import com.sluice.api.webhook.domain.WebhookDelivery;
import com.sluice.api.webhook.domain.WebhookDeliveryAttempt;
import com.sluice.api.webhook.domain.WebhookEndpoint;
import com.sluice.api.webhook.repository.WebhookDeliveryAttemptRepository;
import com.sluice.api.webhook.repository.WebhookDeliveryRepository;
import com.sluice.api.webhook.repository.WebhookEndpointRepository;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.io.IOException;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class WebhookDeliveryServiceTest {
    @Test
    void storesEveryAttemptAndRetriesOnlyWithinTheBound() throws Exception {
        Harness harness = new Harness(3);
        when(harness.sender.send(any(), anyString(), anyMap())).thenReturn(503, 204);

        harness.service.deliverBatch();
        assertEquals("PENDING", harness.delivery.getStatus());
        assertEquals(1, harness.delivery.getAttemptCount());
        harness.service.deliverBatch();
        assertEquals("DELIVERED", harness.delivery.getStatus());
        assertEquals(2, harness.delivery.getAttemptCount());
        verify(harness.attempts, times(2)).save(any(WebhookDeliveryAttempt.class));
    }

    @Test
    void defaultBackoffDoublesFromThirtySecondsAndCapsAtOneHour() throws Exception {
        WebhookDeliveryService service = new Harness(12).service;

        long[] expectedSeconds = {30, 60, 120, 240, 480, 960, 1920, 3600, 3600, 3600, 3600, 3600};
        for (int attempt = 1; attempt <= 12; attempt++) {
            assertEquals(Duration.ofSeconds(expectedSeconds[attempt - 1]), service.backoffFor(attempt),
                    "delay after attempt " + attempt);
        }
        // Attempt 12 is the last, so only the delays after attempts 1..11 are ever waited.
        long totalSeconds = 0;
        for (int attempt = 1; attempt <= 11; attempt++) totalSeconds += service.backoffFor(attempt).getSeconds();
        assertEquals(18_210, totalSeconds);
        assertTrue(totalSeconds > 5 * 3600 && totalSeconds < 5.1 * 3600);
    }

    @Test
    void backoffDoesNotOverflowForLargeAttemptCounts() throws Exception {
        WebhookDeliveryService service = new Harness(12).service;

        for (int attempt : new int[]{31, 32, 33, 62, 63, 64, 65, 1_000, Integer.MAX_VALUE}) {
            assertEquals(Duration.ofSeconds(3600), service.backoffFor(attempt), "attempt " + attempt);
        }
        assertEquals(Duration.ofSeconds(30), service.backoffFor(0));
        assertEquals(Duration.ofSeconds(30), service.backoffFor(-5));

        WebhookDeliveryService widest = new Harness(12, 120, 86_400, 86_400).service;
        assertEquals(Duration.ofDays(1), widest.backoffFor(1));
        assertEquals(Duration.ofDays(1), widest.backoffFor(Integer.MAX_VALUE));
    }

    @Test
    void backoffAppliesConfiguredBoundsAndKeepsMaximumAtLeastInitial() throws Exception {
        WebhookDeliveryService custom = new Harness(12, 120, 5, 100).service;
        assertEquals(List.of(5L, 10L, 20L, 40L, 80L, 100L, 100L), seconds(custom, 7));

        WebhookDeliveryService inverted = new Harness(12, 120, 60, 10).service;
        assertEquals(List.of(60L, 60L, 60L), seconds(inverted, 3));
    }

    @Test
    void retryRecordsNextAttemptFromTheBackoffNotTheLease() throws Exception {
        Harness harness = new Harness(12);
        when(harness.sender.send(any(), anyString(), anyMap())).thenReturn(503);

        Instant before = Instant.now();
        harness.service.deliverBatch();
        Instant after = Instant.now();

        assertEquals("PENDING", harness.delivery.getStatus());
        assertEquals(1, harness.delivery.getAttemptCount());
        assertEquals("transient_http_status", harness.delivery.getLastError());
        assertFalse(harness.delivery.getNextAttemptAt().isBefore(before.plusSeconds(30)));
        assertFalse(harness.delivery.getNextAttemptAt().isAfter(after.plusSeconds(30)));
    }

    @Test
    void claimedRowIsLeasedAndNoTransactionIsOpenDuringTheSend() throws Exception {
        Harness harness = new Harness(12);
        AtomicInteger openTransactionsDuringSend = new AtomicInteger(-1);
        AtomicInteger commitsBeforeSend = new AtomicInteger(-1);
        AtomicReference<Instant> leaseSeenDuringSend = new AtomicReference<>();
        AtomicInteger attemptDuringSend = new AtomicInteger();
        when(harness.sender.send(any(), anyString(), anyMap())).thenAnswer(invocation -> {
            openTransactionsDuringSend.set(harness.transactions.open);
            commitsBeforeSend.set(harness.transactions.commits);
            leaseSeenDuringSend.set(harness.delivery.getNextAttemptAt());
            attemptDuringSend.set(harness.delivery.getAttemptCount());
            return 204;
        });

        Instant before = Instant.now();
        harness.service.deliverBatch();

        assertEquals(0, openTransactionsDuringSend.get(), "the send must run outside any transaction");
        assertEquals(1, commitsBeforeSend.get(), "the claim must be committed before the send");
        assertEquals(1, attemptDuringSend.get());
        assertFalse(leaseSeenDuringSend.get().isBefore(before.plusSeconds(120)));
        assertFalse(leaseSeenDuringSend.get().isAfter(Instant.now().plusSeconds(120)));
        assertEquals(2, harness.transactions.commits, "one claim transaction and one record transaction");
        assertEquals(0, harness.transactions.open);
        assertEquals("DELIVERED", harness.delivery.getStatus());
    }

    @Test
    void reachingMaximumAttemptsEndsFailed() throws Exception {
        Harness harness = new Harness(2);
        when(harness.sender.send(any(), anyString(), anyMap())).thenReturn(503);

        harness.service.deliverBatch();
        assertEquals("PENDING", harness.delivery.getStatus());
        harness.service.deliverBatch();

        assertEquals("FAILED", harness.delivery.getStatus());
        assertEquals(2, harness.delivery.getAttemptCount());
        assertEquals("webhook_rejected", harness.delivery.getLastError());
        verify(harness.attempts, times(2)).save(any(WebhookDeliveryAttempt.class));
    }

    @Test
    void maximumAttemptsIsClampedToTwentyFive() throws Exception {
        Harness harness = new Harness(1_000);
        when(harness.sender.send(any(), anyString(), anyMap())).thenReturn(503);

        for (int attempt = 1; attempt <= 24; attempt++) {
            harness.service.deliverBatch();
            assertEquals("PENDING", harness.delivery.getStatus(), "attempt " + attempt);
        }
        harness.service.deliverBatch();

        assertEquals(25, harness.delivery.getAttemptCount());
        assertEquals("FAILED", harness.delivery.getStatus());
    }

    @Test
    void maximumAttemptsHasAFloorOfOne() throws Exception {
        Harness harness = new Harness(0);
        when(harness.sender.send(any(), anyString(), anyMap())).thenReturn(503);

        harness.service.deliverBatch();

        assertEquals("FAILED", harness.delivery.getStatus());
        assertEquals(1, harness.delivery.getAttemptCount());
    }

    @Test
    void transportErrorsRetryWhileRejectedStatusesFailImmediately() throws Exception {
        Harness transport = new Harness(12);
        when(transport.sender.send(any(), anyString(), anyMap())).thenThrow(new IOException("connection reset"));
        transport.service.deliverBatch();
        assertEquals("PENDING", transport.delivery.getStatus());
        assertEquals("webhook_transport_error", transport.delivery.getLastError());

        for (int status : new int[]{408, 425, 429, 500, 503}) {
            Harness transientStatus = new Harness(12);
            when(transientStatus.sender.send(any(), anyString(), anyMap())).thenReturn(status);
            transientStatus.service.deliverBatch();
            assertEquals("PENDING", transientStatus.delivery.getStatus(), "status " + status);
        }

        for (int status : new int[]{301, 400, 401, 404, 410}) {
            Harness rejected = new Harness(12);
            when(rejected.sender.send(any(), anyString(), anyMap())).thenReturn(status);
            rejected.service.deliverBatch();
            assertEquals("FAILED", rejected.delivery.getStatus(), "status " + status);
            assertEquals("webhook_rejected", rejected.delivery.getLastError());
        }
    }

    @Test
    void unsafeTargetFailsImmediatelyWithoutSending() throws Exception {
        Harness harness = new Harness(12, 120, 30, 3600, "10.0.0.5");

        harness.service.deliverBatch();

        assertEquals("FAILED", harness.delivery.getStatus());
        assertEquals("unsafe_webhook_target", harness.delivery.getLastError());
        verifyNoInteractions(harness.sender);
    }

    @Test
    void recordSkipsWhenANewerLeaseTookOverTheAttempt() throws Exception {
        Harness harness = new Harness(12);
        AtomicReference<Instant> takeoverLease = new AtomicReference<>();
        when(harness.sender.send(any(), anyString(), anyMap())).thenAnswer(invocation -> {
            // Another instance claims the row after our lease expired: attempt 2 now owns it.
            harness.delivery.beginAttempt();
            harness.delivery.leaseUntil(Instant.now().plusSeconds(120));
            takeoverLease.set(harness.delivery.getNextAttemptAt());
            return 503;
        });

        harness.service.deliverBatch();

        assertEquals("PENDING", harness.delivery.getStatus());
        assertEquals(2, harness.delivery.getAttemptCount());
        assertEquals(takeoverLease.get(), harness.delivery.getNextAttemptAt(), "stale result must not reschedule");
        assertNull(harness.delivery.getLastError());
        verify(harness.attempts, never()).save(any(WebhookDeliveryAttempt.class));
        verifyNoInteractions(harness.metrics);
    }

    @Test
    void recordSkipsWhenTheDeliveryIsNoLongerPending() throws Exception {
        Harness harness = new Harness(12);
        when(harness.sender.send(any(), anyString(), anyMap())).thenAnswer(invocation -> {
            harness.delivery.delivered(); // a takeover already finished it
            return 503;
        });

        harness.service.deliverBatch();

        assertEquals("DELIVERED", harness.delivery.getStatus());
        assertNull(harness.delivery.getLastError());
        verify(harness.attempts, never()).save(any(WebhookDeliveryAttempt.class));
    }

    @Test
    void recordSkipsWhenTheDeliveryWasDeletedDuringTheSend() throws Exception {
        Harness harness = new Harness(12);
        when(harness.sender.send(any(), anyString(), anyMap())).thenAnswer(invocation -> {
            doReturn(Optional.empty()).when(harness.deliveries).findByIdForUpdate(harness.delivery.getId());
            return 204;
        });

        harness.service.deliverBatch();

        verify(harness.attempts, never()).save(any(WebhookDeliveryAttempt.class));
    }

    @Test
    void attemptNumbersAreRecordedInClaimOrder() throws Exception {
        Harness harness = new Harness(12);
        when(harness.sender.send(any(), anyString(), anyMap())).thenReturn(503, 503, 204);

        harness.service.deliverBatch();
        harness.service.deliverBatch();
        harness.service.deliverBatch();

        List<Integer> numbers = new ArrayList<>();
        var captor = org.mockito.ArgumentCaptor.forClass(WebhookDeliveryAttempt.class);
        verify(harness.attempts, times(3)).save(captor.capture());
        captor.getAllValues().forEach(attempt -> numbers.add(attempt.getAttemptNumber()));
        assertEquals(List.of(1, 2, 3), numbers);
    }

    @Test
    void rowWhoseEveryAttemptWasClaimedWithoutAResultFailsInsteadOfLoopingAfterACrash() throws Exception {
        Harness harness = new Harness(3);
        // Three attempts were claimed and the process died each time before recording a result.
        harness.delivery.beginAttempt();
        harness.delivery.beginAttempt();
        harness.delivery.beginAttempt();

        harness.service.deliverBatch();

        assertEquals("FAILED", harness.delivery.getStatus());
        assertEquals(3, harness.delivery.getAttemptCount());
        assertEquals("webhook_attempts_exhausted", harness.delivery.getLastError());
        verifyNoInteractions(harness.sender);
    }

    @Test
    void deliveryRetryUsesTheSuppliedDelay() {
        WebhookDelivery delivery = new WebhookDelivery(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                UUID.randomUUID(), UUID.randomUUID(), "run.completed", "{}", Instant.now());
        delivery.beginAttempt();

        Instant before = Instant.now();
        delivery.retry("transient_http_status", Duration.ofSeconds(90));
        Instant after = Instant.now();

        assertEquals("PENDING", delivery.getStatus());
        assertFalse(delivery.getNextAttemptAt().isBefore(before.plusSeconds(90)));
        assertFalse(delivery.getNextAttemptAt().isAfter(after.plusSeconds(90)));
    }

    private static List<Long> seconds(WebhookDeliveryService service, int attempts) {
        List<Long> result = new ArrayList<>();
        for (int attempt = 1; attempt <= attempts; attempt++) result.add(service.backoffFor(attempt).getSeconds());
        return result;
    }

    private static WebhookSecretCipher cipher() {
        byte[] wrappingKey = new byte[32];
        java.util.Arrays.fill(wrappingKey, (byte) 7);
        return new WebhookSecretCipher(new LocalDataKeyWrapper("v1", Map.of("v1", wrappingKey)));
    }

    /** Counts transaction boundaries so tests can prove when the send runs relative to them. */
    private static final class CountingTransactionManager implements PlatformTransactionManager {
        int open;
        int commits;

        @Override public TransactionStatus getTransaction(TransactionDefinition definition) {
            open++;
            return new SimpleTransactionStatus();
        }

        @Override public void commit(TransactionStatus status) { open--; commits++; }

        @Override public void rollback(TransactionStatus status) { open--; }
    }

    private static final class Harness {
        final WebhookDelivery delivery;
        final WebhookDeliveryRepository deliveries = mock(WebhookDeliveryRepository.class);
        final WebhookDeliveryAttemptRepository attempts = mock(WebhookDeliveryAttemptRepository.class);
        final WebhookSender sender = mock(WebhookSender.class);
        final SluiceMetrics metrics = mock(SluiceMetrics.class);
        final CountingTransactionManager transactions = new CountingTransactionManager();
        final WebhookDeliveryService service;

        Harness(int maxAttempts) throws Exception {
            this(maxAttempts, 120, 30, 3600);
        }

        Harness(int maxAttempts, long leaseSeconds, long initialBackoffSeconds, long maxBackoffSeconds)
                throws Exception {
            this(maxAttempts, leaseSeconds, initialBackoffSeconds, maxBackoffSeconds, "203.0.113.10");
        }

        Harness(int maxAttempts, long leaseSeconds, long initialBackoffSeconds, long maxBackoffSeconds,
                String resolvedAddress) throws Exception {
            UUID projectId = UUID.randomUUID();
            UUID endpointId = UUID.randomUUID();
            delivery = new WebhookDelivery(UUID.randomUUID(), UUID.randomUUID(), endpointId,
                    projectId, UUID.randomUUID(), "run.completed", "{\"status\":\"COMPLETED\"}", Instant.now());
            WebhookSecretCipher secretCipher = cipher();
            WebhookEndpoint endpoint = new WebhookEndpoint(endpointId, projectId, "https://hooks.example.test/run",
                    secretCipher.encrypt(projectId, endpointId, "secret".getBytes(StandardCharsets.UTF_8)),
                    Instant.now());
            WebhookEndpointRepository endpoints = mock(WebhookEndpointRepository.class);
            when(deliveries.lockNextBatch(5)).thenReturn(List.of(delivery));
            when(deliveries.findByIdForUpdate(delivery.getId())).thenReturn(Optional.of(delivery));
            when(endpoints.findByIdAndProjectId(endpointId, projectId)).thenReturn(Optional.of(endpoint));
            WebhookTargetValidator targets = new WebhookTargetValidator(
                    ignored -> new InetAddress[]{InetAddress.getByName(resolvedAddress)});
            service = new WebhookDeliveryService(deliveries, attempts, endpoints, targets, new WebhookSigner(),
                    secretCipher, sender, new ObjectMapper(), metrics, transactions, 5, maxAttempts,
                    leaseSeconds, initialBackoffSeconds, maxBackoffSeconds);
        }
    }
}
