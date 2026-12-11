package com.sluice.api.job.service;

import com.sluice.api.job.domain.JobStatus;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JobEventServiceTest {
    private final TestableService service = new TestableService();

    @Test
    void sendsInitialSnapshotOnSubscribe() {
        UUID jobId = UUID.randomUUID();

        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);

        RecordingEmitter emitter = service.emitters.get(0);
        assertEquals(List.of("QUEUED"), emitter.statuses());
        assertEquals(jobId, emitter.updates().get(0).jobId());
        assertFalse(emitter.completed);
        assertTrue(service.subscribedJobIds().contains(jobId));
    }

    @Test
    void subscribingToTerminalJobSendsOneEventAndCompletes() {
        for (JobStatus terminal : List.of(JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.REVIEW_REQUIRED)) {
            TestableService fresh = new TestableService();
            UUID jobId = UUID.randomUUID();

            fresh.subscribeToJobEvents(jobId, terminal);

            RecordingEmitter emitter = fresh.emitters.get(0);
            assertEquals(List.of(terminal.name()), emitter.statuses());
            assertTrue(emitter.completed);
            assertTrue(fresh.subscribedJobIds().isEmpty());
        }
    }

    @Test
    void broadcastSendsOnlyOnChange() {
        UUID jobId = UUID.randomUUID();
        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);
        RecordingEmitter emitter = service.emitters.get(0);

        service.broadcastChanges(Map.of(jobId, JobStatus.QUEUED));
        assertEquals(List.of("QUEUED"), emitter.statuses());

        service.broadcastChanges(Map.of(jobId, JobStatus.RUNNING));
        service.broadcastChanges(Map.of(jobId, JobStatus.RUNNING));
        assertEquals(List.of("QUEUED", "RUNNING"), emitter.statuses());
        assertFalse(emitter.completed);
    }

    @Test
    void terminalStatusesCompleteAndForgetTheJob() {
        for (JobStatus terminal : List.of(JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.REVIEW_REQUIRED)) {
            TestableService fresh = new TestableService();
            UUID jobId = UUID.randomUUID();
            fresh.subscribeToJobEvents(jobId, JobStatus.RUNNING);
            fresh.subscribeToJobEvents(jobId, JobStatus.RUNNING);

            fresh.broadcastChanges(Map.of(jobId, terminal));

            for (RecordingEmitter emitter : fresh.emitters) {
                assertEquals(List.of("RUNNING", terminal.name()), emitter.statuses());
                assertTrue(emitter.completed);
            }
            assertTrue(fresh.subscribedJobIds().isEmpty());

            // Tracking was cleared: a new subscriber to the same id gets a fresh snapshot and a later change.
            fresh.subscribeToJobEvents(jobId, JobStatus.RUNNING);
            RecordingEmitter again = fresh.emitters.get(2);
            fresh.broadcastChanges(Map.of(jobId, JobStatus.RUNNING));
            assertEquals(List.of("RUNNING"), again.statuses());
        }
    }

    @Test
    void lateSubscriberWithStaleSnapshotIsCaughtUpOnNextBroadcast() {
        UUID jobId = UUID.randomUUID();
        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);
        service.broadcastChanges(Map.of(jobId, JobStatus.RUNNING));
        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);
        RecordingEmitter late = service.emitters.get(1);

        service.broadcastChanges(Map.of(jobId, JobStatus.RUNNING));

        assertEquals(List.of("QUEUED", "RUNNING"), late.statuses());
    }

    @Test
    void failedSendRemovesEmitter() {
        UUID jobId = UUID.randomUUID();
        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);
        RecordingEmitter emitter = service.emitters.get(0);
        emitter.failSends = true;

        service.broadcastChanges(Map.of(jobId, JobStatus.RUNNING));

        assertTrue(emitter.completedWithError);
        assertTrue(service.subscribedJobIds().isEmpty());
    }

    @Test
    void heartbeatSendsCommentToOpenEmitters() {
        UUID jobId = UUID.randomUUID();
        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);
        RecordingEmitter emitter = service.emitters.get(0);

        service.sendHeartbeats();

        assertEquals(1, emitter.heartbeats);
        assertEquals(List.of("QUEUED"), emitter.statuses());
    }

    @Test
    void eventKeepsWireContract() {
        UUID jobId = UUID.randomUUID();
        service.subscribeToJobEvents(jobId, JobStatus.QUEUED);

        String frame = service.emitters.get(0).frames.get(0);

        assertTrue(frame.contains("event:JobStatusChanged"));
        assertTrue(frame.contains("id:"));
    }

    private static final class TestableService extends JobEventService {
        final List<RecordingEmitter> emitters = new ArrayList<>();

        @Override
        SseEmitter createEmitter() {
            RecordingEmitter emitter = new RecordingEmitter();
            emitters.add(emitter);
            return emitter;
        }
    }

    private static final class RecordingEmitter extends SseEmitter {
        final List<JobEventService.JobStatusUpdate> sent = new ArrayList<>();
        final List<String> frames = new ArrayList<>();
        int heartbeats;
        boolean failSends;
        boolean completed;
        boolean completedWithError;

        List<JobEventService.JobStatusUpdate> updates() {
            return sent;
        }

        List<String> statuses() {
            return sent.stream().map(JobEventService.JobStatusUpdate::status).toList();
        }

        @Override
        public synchronized void send(SseEventBuilder builder) throws IOException {
            if (failSends) {
                throw new IOException("broken pipe");
            }
            StringBuilder frame = new StringBuilder();
            boolean update = false;
            for (var item : builder.build()) {
                Object data = item.getData();
                if (data instanceof JobEventService.JobStatusUpdate statusUpdate) {
                    sent.add(statusUpdate);
                    update = true;
                } else {
                    frame.append(data);
                }
            }
            if (update) {
                frames.add(frame.toString());
            } else if (frame.toString().contains(":keepalive")) {
                heartbeats++;
            }
        }

        @Override
        public synchronized void complete() {
            completed = true;
        }

        @Override
        public synchronized void completeWithError(Throwable ex) {
            completedWithError = true;
        }
    }
}
