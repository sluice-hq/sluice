package com.sluice.api.job.service;

import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.runtime.ConditionalOnApiRuntime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Feeds run status changes to SSE subscribers by polling committed state. Polling (rather than an
 * in-process event) is what lets API and worker run as separate processes.
 */
@Component
@ConditionalOnApiRuntime
public class JobStatusPoller {
    static final int CHUNK_SIZE = 500;
    private static final Logger log = LoggerFactory.getLogger(JobStatusPoller.class);

    private final JobRepository jobs;
    private final JobEventService events;
    private final long heartbeatIntervalNanos;
    private long lastHeartbeatNanos = System.nanoTime();

    public JobStatusPoller(JobRepository jobs, JobEventService events,
                           @Value("${sluice.events.heartbeat-interval-ms:30000}") long heartbeatIntervalMs) {
        this.jobs = jobs;
        this.events = events;
        this.heartbeatIntervalNanos = heartbeatIntervalMs * 1_000_000L;
    }

    @Scheduled(fixedDelayString = "${sluice.events.poll-interval-ms:1000}", scheduler = "jobEventTaskScheduler")
    public void poll() {
        try {
            Set<UUID> subscribed = events.subscribedJobIds();
            if (subscribed.isEmpty()) {
                return;
            }
            Map<UUID, JobStatus> statuses = new HashMap<>();
            List<UUID> ids = new ArrayList<>(subscribed);
            for (int from = 0; from < ids.size(); from += CHUNK_SIZE) {
                List<UUID> chunk = ids.subList(from, Math.min(from + CHUNK_SIZE, ids.size()));
                for (JobRepository.JobStatusView view : jobs.findStatusesByIdIn(chunk)) {
                    statuses.put(view.getId(), view.getStatus());
                }
            }
            events.broadcastChanges(statuses);

            long now = System.nanoTime();
            if (now - lastHeartbeatNanos >= heartbeatIntervalNanos) {
                lastHeartbeatNanos = now;
                events.sendHeartbeats();
            }
        } catch (RuntimeException e) {
            log.warn("run_status_poll_failed reason={}", e.getClass().getSimpleName());
        }
    }
}
