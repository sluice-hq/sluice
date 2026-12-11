package com.sluice.api.job.service;

import com.sluice.api.job.domain.JobStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Holds the SSE emitters of this JVM and fans out run status changes to them.
 *
 * <p>Status changes are not pushed in-process: in a split deployment the worker JVM performs the
 * transitions, so {@link JobStatusPoller} feeds committed statuses into {@link #broadcastChanges}.
 */
@Service
public class JobEventService {
    private static final Logger log = LoggerFactory.getLogger(JobEventService.class);
    private static final long EMITTER_TIMEOUT_MS = 3_600_000L;

    private final ConcurrentHashMap<UUID, List<SseEmitter>> emitters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<UUID, JobStatus> lastSentStatuses = new ConcurrentHashMap<>();

    /**
     * Opens a stream for the job and immediately sends {@code currentStatus} as an initial snapshot.
     * A job that is already terminal gets that single event and a completed stream.
     */
    public SseEmitter subscribeToJobEvents(UUID jobId, JobStatus currentStatus) {
        SseEmitter emitter = createEmitter();
        if (currentStatus.isTerminal()) {
            if (send(emitter, jobId, currentStatus)) {
                emitter.complete();
            }
            return emitter;
        }

        // Atomic per key with removeEmitter, so an emitter can never join a list that is being dropped from the map.
        emitters.compute(jobId, (id, list) -> {
            List<SseEmitter> target = list == null ? new CopyOnWriteArrayList<>() : list;
            target.add(emitter);
            return target;
        });
        emitter.onCompletion(() -> removeEmitter(jobId, emitter));
        emitter.onTimeout(() -> removeEmitter(jobId, emitter));
        emitter.onError(e -> removeEmitter(jobId, emitter));

        // If other subscribers already saw a different status, forget it so the next poll re-broadcasts
        // to everyone rather than leaving this subscriber stuck on a stale snapshot.
        lastSentStatuses.compute(jobId, (id, last) -> last == null || last == currentStatus ? currentStatus : null);
        if (!send(emitter, jobId, currentStatus)) {
            removeEmitter(jobId, emitter);
        }
        return emitter;
    }

    public Set<UUID> subscribedJobIds() {
        return new HashSet<>(emitters.keySet());
    }

    /** Broadcasts only the statuses that differ from the last one sent for that job. */
    public void broadcastChanges(Map<UUID, JobStatus> currentStatuses) {
        currentStatuses.forEach((jobId, status) -> {
            if (status == null || status == lastSentStatuses.get(jobId)) {
                return;
            }
            List<SseEmitter> jobEmitters = emitters.get(jobId);
            if (jobEmitters == null) {
                return;
            }
            lastSentStatuses.put(jobId, status);
            for (SseEmitter emitter : jobEmitters) {
                if (!send(emitter, jobId, status)) {
                    removeEmitter(jobId, emitter);
                } else if (status.isTerminal()) {
                    emitter.complete();
                    removeEmitter(jobId, emitter);
                }
            }
            // Terminal emitters remove themselves above. Do not drop the whole entry here: a subscriber that
            // registered while this loop ran (holding a stale snapshot) must stay so the next poll catches it up.
        });
    }

    /** Sends an SSE comment to every open emitter so idle-timeout proxies keep the connection open. */
    public void sendHeartbeats() {
        emitters.forEach((jobId, jobEmitters) -> {
            for (SseEmitter emitter : jobEmitters) {
                try {
                    emitter.send(SseEmitter.event().comment("keepalive"));
                } catch (IOException | IllegalStateException e) {
                    emitter.completeWithError(e);
                    removeEmitter(jobId, emitter);
                }
            }
        });
    }

    SseEmitter createEmitter() {
        return new SseEmitter(EMITTER_TIMEOUT_MS);
    }

    private boolean send(SseEmitter emitter, UUID jobId, JobStatus status) {
        try {
            emitter.send(SseEmitter.event()
                    .id(UUID.randomUUID().toString())
                    .name("JobStatusChanged")
                    .data(new JobStatusUpdate(jobId, status.name(), Instant.now())));
            return true;
        } catch (IOException | IllegalStateException e) {
            log.debug("sse_send_failed jobId={} reason={}", jobId, e.getClass().getSimpleName());
            emitter.completeWithError(e);
            return false;
        }
    }

    private void removeEmitter(UUID jobId, SseEmitter emitter) {
        emitters.computeIfPresent(jobId, (id, list) -> {
            list.remove(emitter);
            if (!list.isEmpty()) {
                return list;
            }
            lastSentStatuses.remove(id);
            return null;
        });
    }

    public record JobStatusUpdate(UUID jobId, String status, Instant timestamp) {}
}
