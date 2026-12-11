package com.sluice.api.job.service;

import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class JobStatusPollerTest {
    private final JobRepository jobs = mock(JobRepository.class);
    private final JobEventService events = mock(JobEventService.class);

    @Test
    void doesNotTouchDatabaseWithoutSubscribers() {
        when(events.subscribedJobIds()).thenReturn(Set.of());

        poller(Long.MAX_VALUE / 2_000_000L).poll();

        verifyNoInteractions(jobs);
        verify(events, never()).broadcastChanges(any());
    }

    @Test
    void queriesStatusesAndBroadcastsThem() {
        UUID id = UUID.randomUUID();
        when(events.subscribedJobIds()).thenReturn(Set.of(id));
        JobRepository.JobStatusView running = view(id, JobStatus.RUNNING);
        when(jobs.findStatusesByIdIn(any())).thenReturn(List.of(running));

        poller(Long.MAX_VALUE / 2_000_000L).poll();

        verify(events).broadcastChanges(Map.of(id, JobStatus.RUNNING));
        verify(events, never()).sendHeartbeats();
    }

    @Test
    @SuppressWarnings("unchecked")
    void chunksLargeIdSets() {
        Set<UUID> ids = new HashSet<>();
        for (int i = 0; i < 1201; i++) ids.add(UUID.randomUUID());
        when(events.subscribedJobIds()).thenReturn(ids);
        when(jobs.findStatusesByIdIn(any())).thenReturn(List.of());

        poller(Long.MAX_VALUE / 2_000_000L).poll();

        ArgumentCaptor<Collection<UUID>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(jobs, times(3)).findStatusesByIdIn(captor.capture());
        List<Integer> sizes = new ArrayList<>();
        Set<UUID> seen = new HashSet<>();
        captor.getAllValues().forEach(chunk -> {
            sizes.add(chunk.size());
            seen.addAll(chunk);
        });
        assertEquals(List.of(500, 500, 201), sizes);
        assertEquals(ids, seen);
    }

    @Test
    void swallowsRepositoryFailures() {
        when(events.subscribedJobIds()).thenReturn(Set.of(UUID.randomUUID()));
        when(jobs.findStatusesByIdIn(any())).thenThrow(new IllegalStateException("db down"));

        poller(Long.MAX_VALUE / 2_000_000L).poll();

        verify(events, never()).broadcastChanges(any());
    }

    @Test
    void sendsHeartbeatsWhenDue() {
        UUID id = UUID.randomUUID();
        when(events.subscribedJobIds()).thenReturn(Set.of(id));
        when(jobs.findStatusesByIdIn(any())).thenReturn(List.of());

        poller(0).poll();

        verify(events).sendHeartbeats();
    }

    private JobStatusPoller poller(long heartbeatMs) {
        return new JobStatusPoller(jobs, events, heartbeatMs);
    }

    private static JobRepository.JobStatusView view(UUID id, JobStatus status) {
        JobRepository.JobStatusView view = mock(JobRepository.JobStatusView.class);
        when(view.getId()).thenReturn(id);
        when(view.getStatus()).thenReturn(status);
        return view;
    }
}
