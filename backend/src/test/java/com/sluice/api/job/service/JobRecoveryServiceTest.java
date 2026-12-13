package com.sluice.api.job.service;

import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobRecoveryServiceTest {
    private final JobRepository jobs = mock(JobRepository.class);
    private final JobService jobService = mock(JobService.class);

    @Test
    void oneRunThatCannotBeRequeuedDoesNotStopTheOthers() {
        UUID bad = UUID.randomUUID();
        UUID good = UUID.randomUUID();
        UUID lostRace = UUID.randomUUID();
        when(jobService.findDueRetryIds(25)).thenReturn(List.of(bad, lostRace, good));
        when(jobService.requeueDueRetry(bad)).thenThrow(new IllegalStateException("outbox write failed"));
        when(jobService.requeueDueRetry(lostRace)).thenReturn(false);
        when(jobService.requeueDueRetry(good)).thenReturn(true);

        assertEquals(1, new JobRecoveryService(jobs, jobService, Duration.ofHours(1)).requeueDueRetries(25));

        verify(jobService).requeueDueRetry(good);
    }

    @Test
    void zombieScanUsesTheConfiguredStaleWindowAndTheSharedRecoveryRule() {
        Instant claimed = Instant.now().minusSeconds(600);
        Job stuck = new Job(UUID.randomUUID(), UUID.randomUUID(), JobStatus.RUNNING, claimed, claimed,
                UUID.randomUUID());
        when(jobs.findByStatusAndUpdatedAtBefore(eq(JobStatus.RUNNING), any())).thenReturn(List.of(stuck));
        when(jobService.recoverInterruptedRun(eq(stuck.getId()), any())).thenReturn(Optional.of(JobStatus.FAILED));
        Instant before = Instant.now();

        new JobRecoveryService(jobs, jobService, Duration.ofMinutes(5)).recoverZombies();

        org.mockito.ArgumentCaptor<Instant> threshold = org.mockito.ArgumentCaptor.forClass(Instant.class);
        verify(jobs).findByStatusAndUpdatedAtBefore(eq(JobStatus.RUNNING), threshold.capture());
        assertEquals(true, !threshold.getValue().isBefore(before.minus(Duration.ofMinutes(5)))
                && !threshold.getValue().isAfter(Instant.now().minus(Duration.ofMinutes(5))));
        verify(jobService).recoverInterruptedRun(eq(stuck.getId()), eq(threshold.getValue()));
    }

    @Test
    void aNonPositiveStaleWindowIsRejected() {
        assertThrows(IllegalArgumentException.class,
                () -> new JobRecoveryService(jobs, jobService, Duration.ZERO));
    }
}
