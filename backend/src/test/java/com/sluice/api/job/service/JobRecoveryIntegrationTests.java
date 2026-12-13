package com.sluice.api.job.service;

import com.sluice.api.asset.domain.Asset;
import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.project.domain.Project;
import com.sluice.api.project.repository.ProjectRepository;
import com.sluice.api.support.SluiceIntegrationTest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Runs the retry requeue and the interrupted-run recovery against PostgreSQL (Testcontainers). */
@SluiceIntegrationTest
class JobRecoveryIntegrationTests {
    @Autowired private ProjectRepository projects;
    @Autowired private AssetRepository assets;
    @Autowired private JobRepository jobs;
    @Autowired private JobService jobService;
    @Autowired private PlatformTransactionManager transactions;
    @Autowired private JdbcTemplate jdbc;
    private UUID projectId;
    private UUID assetId;

    @BeforeEach
    void seed() {
        projectId = UUID.randomUUID();
        assetId = UUID.randomUUID();
        projects.saveAndFlush(new Project(projectId, "Recovery project", Instant.now()));
        assets.saveAndFlush(new Asset(assetId, "input.png", 128L, "image/png",
                "fixture://input", Asset.UploadStatus.COMPLETED, Instant.now(), projectId));
    }

    @AfterEach
    void cleanup() {
        jdbc.update("delete from outbox_events where project_id = ?", projectId);
        jdbc.update("delete from run_attempts where job_id in (select id from jobs where project_id = ?)", projectId);
        jdbc.update("delete from jobs where project_id = ?", projectId);
        jdbc.update("delete from assets where project_id = ?", projectId);
        jdbc.update("delete from projects where id = ?", projectId);
    }

    @Test
    void aRetryThatAnotherInstanceHasLockedIsSkippedAndNotRequeuedTwice() throws Exception {
        Job due = save(JobStatus.RETRY_WAIT, 1, Instant.now().minusSeconds(60));
        ExecutorService otherInstance = Executors.newSingleThreadExecutor();
        try {
            boolean requeuedWhileLocked = new TransactionTemplate(transactions).execute(status -> {
                assertTrue(jobs.lockDueRetry(due.getId(), Instant.now()).isPresent());
                try {
                    // A different thread has its own connection and transaction, like a second API instance.
                    return otherInstance.submit(() -> jobService.requeueDueRetry(due.getId())).get(10, TimeUnit.SECONDS);
                } catch (Exception exception) {
                    throw new IllegalStateException(exception);
                }
            });

            assertFalse(requeuedWhileLocked);
            assertEquals(JobStatus.RETRY_WAIT, jobs.findById(due.getId()).orElseThrow().getStatus());

            assertTrue(jobService.requeueDueRetry(due.getId()));
            Job requeued = jobs.findById(due.getId()).orElseThrow();
            assertEquals(JobStatus.QUEUED, requeued.getStatus());
            assertNull(requeued.getNextRetryAt());
            assertEquals(1, jdbc.queryForObject(
                    "select count(*) from outbox_events where aggregate_id = ? and event_type = 'run.queued'",
                    Integer.class, due.getId()));

            // The second instance arrives after the first committed: the run is no longer RETRY_WAIT.
            assertFalse(jobService.requeueDueRetry(due.getId()));
            assertEquals(1, jdbc.queryForObject(
                    "select count(*) from outbox_events where aggregate_id = ? and event_type = 'run.queued'",
                    Integer.class, due.getId()));
        } finally {
            otherInstance.shutdownNow();
        }
    }

    @Test
    void retriesNotYetDueAreNotRequeued() {
        Job later = save(JobStatus.RETRY_WAIT, 1, Instant.now().plusSeconds(600));

        assertFalse(jobService.requeueDueRetry(later.getId()));
        assertFalse(jobService.findDueRetryIds(25).contains(later.getId()));
    }

    @Test
    void recoveryRequeuesEveryDueRetryOnceAndStopsAtTheBatchSize() {
        Job first = save(JobStatus.RETRY_WAIT, 1, Instant.now().minusSeconds(120));
        Job second = save(JobStatus.RETRY_WAIT, 1, Instant.now().minusSeconds(60));
        JobRecoveryService recovery = new JobRecoveryService(jobs, jobService, Duration.ofHours(1));

        assertEquals(2, recovery.requeueDueRetries(25));
        assertEquals(JobStatus.QUEUED, jobs.findById(first.getId()).orElseThrow().getStatus());
        assertEquals(JobStatus.QUEUED, jobs.findById(second.getId()).orElseThrow().getStatus());
        assertEquals(0, recovery.requeueDueRetries(25));
    }

    @Test
    void aWorkerKillingRunIsRetriedUntilTheSharedLimitThenFailedAsRetryExhausted() {
        Job run = save(JobStatus.RUNNING, 0, null);
        JobRecoveryService recovery = new JobRecoveryService(jobs, jobService, Duration.ofMillis(1));

        for (int attempt = 1; attempt < JobService.MAX_ATTEMPTS; attempt++) {
            sleepPastStaleWindow();
            recovery.recoverZombies();
            Job retried = jobs.findById(run.getId()).orElseThrow();
            assertEquals(JobStatus.RETRY_WAIT, retried.getStatus(), "attempt " + attempt);
            assertEquals(attempt, retried.getRetryCount());
            assertEquals("worker_interrupted", retried.getErrorCode());
            assertTrue(jobService.requeueDueRetry(run.getId()));
            assertEquals(1, jobService.claimQueuedJob(run.getId()).map(claimed -> 1).orElse(0));
        }

        sleepPastStaleWindow();
        recovery.recoverZombies();

        Job exhausted = jobs.findById(run.getId()).orElseThrow();
        assertEquals(JobStatus.FAILED, exhausted.getStatus());
        assertEquals("retry_exhausted", exhausted.getErrorCode());
        assertNull(exhausted.getNextRetryAt());
        sleepPastStaleWindow();
        recovery.recoverZombies();
        assertEquals(JobStatus.FAILED, jobs.findById(run.getId()).orElseThrow().getStatus());
    }

    private Job save(JobStatus status, int retryCount, Instant nextRetryAt) {
        Instant now = Instant.now();
        Job job = new Job(UUID.randomUUID(), assetId, status, now, now, projectId);
        job.setRetryCount(retryCount);
        job.setNextRetryAt(nextRetryAt);
        return jobs.saveAndFlush(job);
    }

    private static void sleepPastStaleWindow() {
        try {
            Thread.sleep(25);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
        }
    }
}
