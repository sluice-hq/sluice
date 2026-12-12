package com.sluice.api.dashboard.service;

import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.auth.domain.ProjectContext;
import com.sluice.api.dashboard.dto.DashboardResponse;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.observability.DependencyHealthService;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DashboardServiceTest {

    @Test
    void scopesEveryDashboardQueryToCurrentProject() {
        UUID projectId = UUID.randomUUID();
        AssetRepository assets = mock(AssetRepository.class);
        JobRepository jobs = mock(JobRepository.class);
        DependencyHealthService health = mock(DependencyHealthService.class);
        when(health.current()).thenReturn(List.of());
        when(assets.countByProjectId(projectId)).thenReturn(3L);
        when(jobs.countJobsByStatusAndProjectId(projectId))
                .thenReturn(List.<Object[]>of(new Object[]{JobStatus.COMPLETED, 2L}, new Object[]{JobStatus.FAILED, 2L}));
        when(assets.findTop5ByProjectIdOrderByCreatedAtDesc(projectId)).thenReturn(List.of());
        when(jobs.findTop5ByProjectIdOrderByCreatedAtDesc(projectId)).thenReturn(List.of());

        DashboardResponse response = new DashboardService(assets, jobs, health)
                .getDashboardOverview(new ProjectContext(projectId, null, true));

        assertEquals(3, response.getTotalAssets());
        assertEquals(4, response.getTotalJobs());
        assertEquals(2, response.getCompletedJobs());
        verify(assets).countByProjectId(projectId);
        verify(jobs).countJobsByStatusAndProjectId(projectId);
    }
}
