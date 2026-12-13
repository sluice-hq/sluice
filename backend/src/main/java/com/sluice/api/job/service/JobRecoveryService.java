package com.sluice.api.job.service;

import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.runtime.ConditionalOnApiRuntime;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
@Profile("!test")
@ConditionalOnApiRuntime
public class JobRecoveryService {
    private static final Logger log = LoggerFactory.getLogger(JobRecoveryService.class);

    private final JobRepository jobRepository;
    private final JobService jobService;
    private final Duration zombieStaleAfter;

    public JobRecoveryService(JobRepository jobRepository, JobService jobService,
                              @Value("${sluice.recovery.zombie.stale-after:PT1H}") Duration zombieStaleAfter) {
        if (zombieStaleAfter == null || zombieStaleAfter.isZero() || zombieStaleAfter.isNegative()) {
            throw new IllegalArgumentException("sluice.recovery.zombie.stale-after must be positive");
        }
        this.jobRepository = jobRepository;
        this.jobService = jobService;
        this.zombieStaleAfter = zombieStaleAfter;
    }

    @Scheduled(fixedDelayString = "${sluice.recovery.zombie.rate:60000}")
    public void recoverZombies() {
        // Zombie scan: a run stuck in RUNNING past the stale window is retried, or failed once it has used its
        // attempts. Nothing refreshes a run's updated_at while it executes, so the window runs from the claim.
        Instant threshold = Instant.now().minus(zombieStaleAfter);
        List<Job> zombies = jobRepository.findByStatusAndUpdatedAtBefore(JobStatus.RUNNING, threshold);

        for (Job job : zombies) {
            try {
                Optional<JobStatus> outcome = jobService.recoverInterruptedRun(job.getId(), threshold);
                outcome.ifPresent(status -> log.info("job_recovered jobId={} status={}", job.getId(), status));
            } catch (org.springframework.orm.ObjectOptimisticLockingFailureException e) {
                // Ignore, another instance handled it or the worker just finished
            } catch (Exception e) {
                log.error("job_recovery_failed jobId={}", job.getId(), e);
            }
        }
    }

    @Scheduled(fixedDelayString = "${sluice.recovery.orphan.rate:60000}")
    public void recoverOrphans() {
        requeueDueRetries(25);
    }

    /**
     * Requeues due retries one run per transaction, so a run that cannot be requeued is logged and left for the
     * next pass without undoing the others. Returns how many runs this instance requeued.
     */
    public int requeueDueRetries(int batchSize) {
        int requeued = 0;
        for (UUID id : jobService.findDueRetryIds(batchSize)) {
            try {
                if (jobService.requeueDueRetry(id)) requeued++;
            } catch (org.springframework.orm.ObjectOptimisticLockingFailureException e) {
                // Another instance or a worker changed the run first; nothing left to do for it.
            } catch (Exception e) {
                log.error("job_requeue_failed jobId={}", id, e);
            }
        }
        return requeued;
    }
}
