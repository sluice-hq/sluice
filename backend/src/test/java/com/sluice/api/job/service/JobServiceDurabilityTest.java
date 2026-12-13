package com.sluice.api.job.service;

import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.domain.RunAttempt;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.job.repository.RunAttemptRepository;
import com.sluice.api.outbox.service.OutboxService;
import com.sluice.api.pipeline.service.PipelineService;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class JobServiceDurabilityTest {
    @Test
    void requeueingADueRetryLocksTheRunAndCreatesANewQueueOutboxEvent() {
        Job retry = new Job(UUID.randomUUID(), UUID.randomUUID(), JobStatus.RETRY_WAIT,
                Instant.now(), Instant.now(), UUID.randomUUID());
        retry.setNextRetryAt(Instant.now().minus(1, ChronoUnit.SECONDS));
        JobRepository jobs = mock(JobRepository.class);
        OutboxService outbox = mock(OutboxService.class);
        when(jobs.lockDueRetry(eq(retry.getId()), any())).thenReturn(Optional.of(retry));
        when(jobs.save(retry)).thenReturn(retry);
        JobService service = new JobService(jobs, mock(ApplicationEventPublisher.class),
                mock(PipelineService.class), mock(AssetRepository.class),
                mock(RunAttemptRepository.class), outbox);

        assertTrue(service.requeueDueRetry(retry.getId()));
        assertEquals(JobStatus.QUEUED, retry.getStatus());
        assertNull(retry.getNextRetryAt());
        verify(outbox).createRunQueuedEvent(retry);
    }

    @Test
    void aRetryAnotherInstanceHoldsOrAlreadyMovedOnIsLeftAlone() {
        UUID id = UUID.randomUUID();
        JobRepository jobs = mock(JobRepository.class);
        OutboxService outbox = mock(OutboxService.class);
        when(jobs.lockDueRetry(eq(id), any())).thenReturn(Optional.empty());

        assertFalse(new JobService(jobs, mock(ApplicationEventPublisher.class), mock(PipelineService.class),
                mock(AssetRepository.class), mock(RunAttemptRepository.class), outbox).requeueDueRetry(id));
        verify(jobs, never()).save(any());
        verifyNoInteractions(outbox);
    }

    @Test
    void anInterruptedRunWithAttemptsLeftIsScheduledForRetry() {
        Job running = stale(0);
        JobRepository jobs = mock(JobRepository.class);
        when(jobs.findById(running.getId())).thenReturn(Optional.of(running));
        when(jobs.save(running)).thenReturn(running);

        Optional<JobStatus> outcome = service(jobs, mock(RunAttemptRepository.class))
                .recoverInterruptedRun(running.getId(), Instant.now());

        assertEquals(Optional.of(JobStatus.RETRY_WAIT), outcome);
        assertEquals(1, running.getRetryCount());
        assertEquals("worker_interrupted", running.getErrorCode());
    }

    @Test
    void anInterruptedRunThatUsedAllAttemptsFailsWithRetryExhausted() {
        Job running = stale(JobService.MAX_ATTEMPTS - 1);
        JobRepository jobs = mock(JobRepository.class);
        when(jobs.findById(running.getId())).thenReturn(Optional.of(running));
        when(jobs.save(running)).thenReturn(running);

        Optional<JobStatus> outcome = service(jobs, mock(RunAttemptRepository.class))
                .recoverInterruptedRun(running.getId(), Instant.now());

        assertEquals(Optional.of(JobStatus.FAILED), outcome);
        assertEquals("retry_exhausted", running.getErrorCode());
        assertNull(running.getNextRetryAt());
    }

    @Test
    void aRunThatFinishedOrWasTouchedSinceTheScanIsNotRecovered() {
        Job fresh = stale(0);
        Job completed = new Job(UUID.randomUUID(), UUID.randomUUID(), JobStatus.COMPLETED,
                Instant.now().minusSeconds(7200), Instant.now().minusSeconds(7200), UUID.randomUUID());
        JobRepository jobs = mock(JobRepository.class);
        when(jobs.findById(fresh.getId())).thenReturn(Optional.of(fresh));
        when(jobs.findById(completed.getId())).thenReturn(Optional.of(completed));
        JobService service = service(jobs, mock(RunAttemptRepository.class));

        assertTrue(service.recoverInterruptedRun(fresh.getId(), Instant.now().minusSeconds(7200)).isEmpty());
        assertTrue(service.recoverInterruptedRun(completed.getId(), Instant.now()).isEmpty());
        verify(jobs, never()).save(any());
    }

    private static Job stale(int retryCount) {
        Instant claimed = Instant.now().minusSeconds(3600);
        Job running = new Job(UUID.randomUUID(), UUID.randomUUID(), JobStatus.RUNNING,
                claimed, claimed, UUID.randomUUID());
        running.setRetryCount(retryCount);
        return running;
    }

    @Test
    void onlyTheAtomicQueuedClaimCreatesAnAttempt() {
        UUID id = UUID.randomUUID();
        JobRepository jobs = mock(JobRepository.class);
        RunAttemptRepository attempts = mock(RunAttemptRepository.class);
        when(jobs.claimQueuedJob(eq(id), any(), eq(JobStatus.RUNNING))).thenReturn(0);
        JobService service = service(jobs, attempts);

        assertTrue(service.claimQueuedJob(id).isEmpty());
        verifyNoInteractions(attempts);
    }

    @Test
    void aSuccessfulClaimPersistsTheAttemptNumber() {
        UUID id = UUID.randomUUID();
        Job running = new Job(id, UUID.randomUUID(), JobStatus.RUNNING,
                Instant.now(), Instant.now(), UUID.randomUUID());
        running.setRetryCount(1);
        JobRepository jobs = mock(JobRepository.class);
        RunAttemptRepository attempts = mock(RunAttemptRepository.class);
        when(jobs.claimQueuedJob(eq(id), any(), eq(JobStatus.RUNNING))).thenReturn(1);
        when(jobs.findById(id)).thenReturn(Optional.of(running));

        assertTrue(service(jobs, attempts).claimQueuedJob(id).isPresent());
        verify(attempts).save(argThat(attempt -> attempt.getAttemptNumber() == 2
                && attempt.getStatus().equals("RUNNING")));
    }

    @Test
    void aTerminalRunCannotTransitionBackToRunning() {
        UUID id = UUID.randomUUID();
        Job completed = new Job(id, UUID.randomUUID(), JobStatus.COMPLETED,
                Instant.now(), Instant.now(), UUID.randomUUID());
        JobRepository jobs = mock(JobRepository.class);
        when(jobs.findById(id)).thenReturn(Optional.of(completed));

        assertThrows(IllegalStateException.class,
                () -> service(jobs, mock(RunAttemptRepository.class)).updateJobStatusSystem(id, JobStatus.RUNNING));
    }

    private JobService service(JobRepository jobs, RunAttemptRepository attempts) {
        return new JobService(jobs, mock(ApplicationEventPublisher.class), mock(PipelineService.class),
                mock(AssetRepository.class), attempts, mock(OutboxService.class));
    }
}
