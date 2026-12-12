package com.sluice.api.run.service;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.sluice.api.asset.domain.Asset;
import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.auth.domain.ProjectContext;
import com.sluice.api.governance.GovernanceDecision;
import com.sluice.api.governance.GovernanceDecisionRepository;
import com.sluice.api.governance.GovernanceDecisionValue;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.pipeline.domain.Pipeline;
import com.sluice.api.pipeline.domain.PipelineVersion;
import com.sluice.api.pipeline.repository.PipelineRepository;
import com.sluice.api.pipeline.repository.PipelineVersionRepository;
import com.sluice.api.project.domain.Project;
import com.sluice.api.project.repository.ProjectRepository;
import com.sluice.api.run.dto.RunResponse;
import com.sluice.api.step.domain.StepRun;
import com.sluice.api.step.repository.StepRunRepository;
import com.sluice.api.support.SluiceIntegrationTest;
import jakarta.persistence.EntityManager;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Guards the statement counts of the run list and of inserting entities with code-assigned ids. */
@SluiceIntegrationTest
@TestPropertySource(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
@Transactional
class RunQueryBudgetTests {
    @Autowired private EntityManager entityManager;
    @Autowired private ProjectRepository projects;
    @Autowired private AssetRepository assets;
    @Autowired private PipelineRepository pipelines;
    @Autowired private PipelineVersionRepository versions;
    @Autowired private JobRepository jobs;
    @Autowired private StepRunRepository steps;
    @Autowired private GovernanceDecisionRepository decisions;
    @Autowired private RunService runService;

    private Statistics statistics() {
        return entityManager.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
    }

    @Test
    void runListUsesAFixedNumberOfStatementsRegardlessOfPageSize() {
        UUID projectId = UUID.randomUUID();
        projects.save(new Project(projectId, "Budget project", Instant.now()));
        UUID assetId = UUID.randomUUID();
        assets.save(new Asset(assetId, "input.png", 128L, "image/png", "fixture://input",
                Asset.UploadStatus.COMPLETED, Instant.now(), projectId));
        Pipeline pipeline = pipelines.save(new Pipeline(UUID.randomUUID(), "budget-images", "Budget", null, projectId));
        PipelineVersion version = versions.save(new PipelineVersion(UUID.randomUUID(), pipeline, 1, "PUBLISHED",
                "image/png", JsonNodeFactory.instance.objectNode()));
        Instant newest = Instant.parse("2026-08-30T12:00:00Z");
        List<UUID> runIds = new ArrayList<>();
        for (int index = 0; index < 12; index++) {
            UUID runId = UUID.randomUUID();
            UUID stepId = UUID.randomUUID();
            Job job = new Job(runId, assetId, JobStatus.COMPLETED, newest.minusSeconds(index),
                    newest.minusSeconds(index), projectId);
            job.setPipelineVersionId(version.getId());
            jobs.save(job);
            steps.save(new StepRun(stepId, runId, "govern", "governance.content-safety", "1.0.0", "COMPLETED"));
            steps.save(new StepRun(UUID.randomUUID(), runId, "later", "resize", "1.0.0", "COMPLETED", 1,
                    JsonNodeFactory.instance.objectNode()));
            decisions.save(new GovernanceDecision(UUID.randomUUID(), runId, stepId, "1", "local", "digest-v1", null,
                    GovernanceDecisionValue.ALLOW, JsonNodeFactory.instance.objectNode(),
                    JsonNodeFactory.instance.arrayNode()));
            runIds.add(runId);
        }
        entityManager.flush();
        entityManager.clear();
        statistics().clear();

        Page<RunResponse> page = runService.list(new ProjectContext(projectId, null, true),
                PageRequest.of(0, 10, Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"))));

        assertEquals(12, page.getTotalElements());
        assertEquals(runIds.subList(0, 10), page.getContent().stream().map(RunResponse::id).toList());
        RunResponse first = page.getContent().get(0);
        assertEquals("budget-images", first.pipeline().slug());
        assertEquals(Integer.valueOf(1), first.pipeline().version());
        assertEquals(2, first.steps().size());
        assertEquals("govern", first.steps().get(0).stepId());
        assertEquals("ALLOW", first.governance().decision());
        // page query, page count, pipeline versions, steps, outputs, attempts, governance
        assertTrue(statistics().getPrepareStatementCount() <= 7,
                "run list issued " + statistics().getPrepareStatementCount() + " statements");
    }

    @Test
    void insertingAnEntityWithAssignedIdIssuesNoSelect() {
        entityManager.flush();
        statistics().clear();

        UUID projectId = UUID.randomUUID();
        projects.save(new Project(projectId, "Insert only", Instant.now()));
        entityManager.flush();

        assertEquals(1, statistics().getPrepareStatementCount());
        assertEquals(1, statistics().getEntityInsertCount());

        entityManager.clear();
        Project loaded = projects.findById(projectId).orElseThrow();
        assertFalse(loaded.isNew());
        assertEquals(projectId, projects.save(loaded).getId());
    }
}
