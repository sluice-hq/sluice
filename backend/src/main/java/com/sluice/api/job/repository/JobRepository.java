package com.sluice.api.job.repository;

import com.sluice.api.job.domain.Job;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface JobRepository extends JpaRepository<Job, UUID> {
    long countByStatus(com.sluice.api.job.domain.JobStatus status);

    @org.springframework.data.jpa.repository.Query("SELECT j.status, COUNT(j) FROM Job j GROUP BY j.status")
    java.util.List<Object[]> countJobsByStatus();

    java.util.List<Job> findByStatusAndUpdatedAtBefore(com.sluice.api.job.domain.JobStatus status, java.time.Instant updatedAt);

    java.util.Optional<Job> findByIdAndProjectId(UUID id, UUID projectId);
    org.springframework.data.domain.Page<Job> findAllByProjectId(UUID projectId, org.springframework.data.domain.Pageable pageable);
    java.util.List<Job> findTop5ByProjectIdOrderByCreatedAtDesc(UUID projectId);
    @org.springframework.data.jpa.repository.Query("""
            select j from Job j
            where j.projectId = :projectId
              and (:filterStatus = false or j.status = :status)
              and (:filterFrom = false or j.createdAt >= :fromTime)
              and (:filterTo = false or j.createdAt < :toTime)
              and (:filterPipeline = false or exists (select pv.id from PipelineVersion pv where pv.id = j.pipelineVersionId and pv.pipeline.slug = :pipeline))
              and (:governanceOnly = false or exists (select governance.id from GovernanceDecision governance where governance.jobId = j.id))
              and (:filterDecision = false or exists (select gd.id from GovernanceDecision gd where gd.jobId = j.id and gd.decision = :decision
                   and not exists (select newer.id from GovernanceDecision newer where newer.jobId = gd.jobId
                        and newer.stepRun.stepIndex > gd.stepRun.stepIndex)))
            """)
    org.springframework.data.domain.Page<Job> searchRuns(
            @org.springframework.data.repository.query.Param("projectId") UUID projectId,
            @org.springframework.data.repository.query.Param("filterStatus") boolean filterStatus,
            @org.springframework.data.repository.query.Param("status") com.sluice.api.job.domain.JobStatus status,
            @org.springframework.data.repository.query.Param("filterPipeline") boolean filterPipeline,
            @org.springframework.data.repository.query.Param("pipeline") String pipeline,
            @org.springframework.data.repository.query.Param("filterFrom") boolean filterFrom,
            @org.springframework.data.repository.query.Param("fromTime") java.time.Instant fromTime,
            @org.springframework.data.repository.query.Param("filterTo") boolean filterTo,
            @org.springframework.data.repository.query.Param("toTime") java.time.Instant toTime,
            @org.springframework.data.repository.query.Param("governanceOnly") boolean governanceOnly,
            @org.springframework.data.repository.query.Param("filterDecision") boolean filterDecision,
            @org.springframework.data.repository.query.Param("decision") com.sluice.api.governance.GovernanceDecisionValue decision,
            org.springframework.data.domain.Pageable pageable);
    long countByProjectId(UUID projectId);

    @org.springframework.data.jpa.repository.Query("SELECT j.status, COUNT(j) FROM Job j WHERE j.projectId = :projectId GROUP BY j.status")
    java.util.List<Object[]> countJobsByStatusAndProjectId(
            @org.springframework.data.repository.query.Param("projectId") UUID projectId);

    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("""
            UPDATE Job j
            SET j.status = :newStatus,
                j.updatedAt = :updatedAt,
                j.processingStartedAt = COALESCE(j.processingStartedAt, :updatedAt),
                j.nextRetryAt = null,
                j.version = j.version + 1
            WHERE j.id = :id AND j.status = com.sluice.api.job.domain.JobStatus.QUEUED
            """)
    int claimQueuedJob(
            @org.springframework.data.repository.query.Param("id") UUID id,
            @org.springframework.data.repository.query.Param("updatedAt") java.time.Instant updatedAt,
            @org.springframework.data.repository.query.Param("newStatus") com.sluice.api.job.domain.JobStatus newStatus);

    /** Lightweight read of committed statuses for the SSE poller; avoids loading whole Job rows. */
    @org.springframework.data.jpa.repository.Query("select j.id as id, j.status as status from Job j where j.id in :ids")
    java.util.List<JobStatusView> findStatusesByIdIn(
            @org.springframework.data.repository.query.Param("ids") java.util.Collection<UUID> ids);

    interface JobStatusView {
        UUID getId();

        com.sluice.api.job.domain.JobStatus getStatus();
    }

    /** Ids only, without locks: each candidate is then locked and requeued in its own transaction. */
    @org.springframework.data.jpa.repository.Query("""
            select j.id from Job j
            where j.status = com.sluice.api.job.domain.JobStatus.RETRY_WAIT and j.nextRetryAt < :now
            order by j.nextRetryAt asc
            """)
    java.util.List<UUID> findDueRetryIds(
            @org.springframework.data.repository.query.Param("now") java.time.Instant now,
            org.springframework.data.domain.Pageable pageable);

    /**
     * Locks one still-due retry. A row another instance already holds is skipped, and a row that instance has
     * since moved on is no longer returned, so two API instances never requeue the same run.
     */
    @org.springframework.data.jpa.repository.Query(value = """
            SELECT * FROM jobs
            WHERE id = :id AND status = 'RETRY_WAIT' AND next_retry_at < :now
            FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    java.util.Optional<Job> lockDueRetry(
            @org.springframework.data.repository.query.Param("id") UUID id,
            @org.springframework.data.repository.query.Param("now") java.time.Instant now);
}
