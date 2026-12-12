package com.sluice.api.job.repository;

import com.sluice.api.asset.domain.Asset;
import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.project.domain.Project;
import com.sluice.api.project.repository.ProjectRepository;
import com.sluice.api.support.SluiceIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SluiceIntegrationTest
@Transactional
class JobStatusQueryTests {
    @Autowired private ProjectRepository projects;
    @Autowired private AssetRepository assets;
    @Autowired private JobRepository jobs;

    @Test
    void findStatusesByIdInReturnsOnlyRequestedJobsWithCommittedStatus() {
        UUID projectId = UUID.randomUUID();
        projects.saveAndFlush(new Project(projectId, "Status project", Instant.now()));
        UUID assetId = UUID.randomUUID();
        assets.saveAndFlush(new Asset(assetId, "input.png", 128L, "image/png",
                "fixture://input", Asset.UploadStatus.COMPLETED, Instant.now(), projectId));
        Instant now = Instant.now();
        Job running = new Job(UUID.randomUUID(), assetId, JobStatus.RUNNING, now, now, projectId);
        Job review = new Job(UUID.randomUUID(), assetId, JobStatus.REVIEW_REQUIRED, now, now, projectId);
        Job other = new Job(UUID.randomUUID(), assetId, JobStatus.QUEUED, now, now, projectId);
        jobs.saveAllAndFlush(List.of(running, review, other));

        Map<UUID, JobStatus> statuses = jobs.findStatusesByIdIn(
                        List.of(running.getId(), review.getId(), UUID.randomUUID())).stream()
                .collect(Collectors.toMap(JobRepository.JobStatusView::getId,
                        JobRepository.JobStatusView::getStatus, (a, b) -> a));

        assertEquals(2, statuses.size());
        assertEquals(JobStatus.RUNNING, statuses.get(running.getId()));
        assertEquals(JobStatus.REVIEW_REQUIRED, statuses.get(review.getId()));
        assertTrue(!statuses.containsKey(other.getId()));
    }
}
