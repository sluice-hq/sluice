package com.sluice.api.run.service;

import com.sluice.api.asset.domain.Asset;
import com.sluice.api.asset.dto.AssetResponse;
import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.auth.domain.ProjectContext;
import com.sluice.api.idempotency.domain.IdempotencyRecord;
import com.sluice.api.idempotency.service.IdempotencyService;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.repository.JobRepository;
import com.sluice.api.job.service.JobService;
import com.sluice.api.messaging.dto.JobMessage;
import com.sluice.api.outbox.domain.OutboxEvent;
import com.sluice.api.outbox.service.OutboxService;
import com.sluice.api.pipeline.domain.PipelineVersion;
import com.sluice.api.pipeline.repository.PipelineVersionRepository;
import com.sluice.api.pipeline.service.PipelineService;
import com.sluice.api.step.domain.StepRun;
import com.sluice.api.step.repository.StepRunRepository;
import com.sluice.api.run.dto.CreateRunRequest;
import com.sluice.api.run.dto.RunResponse;
import com.sluice.api.job.repository.RunAttemptRepository;
import com.sluice.api.webhook.repository.WebhookEndpointRepository;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.time.Instant;

@Service
public class RunService {
    public record RunFilters(com.sluice.api.job.domain.JobStatus status, String pipeline, Instant from,
                             Instant to, com.sluice.api.governance.GovernanceDecisionValue decision,
                             boolean governanceOnly) {
        public RunFilters(com.sluice.api.job.domain.JobStatus status, String pipeline, Instant from,
                          Instant to, com.sluice.api.governance.GovernanceDecisionValue decision) {
            this(status, pipeline, from, to, decision, false);
        }

        public static RunFilters empty() { return new RunFilters(null, null, null, null, null, false); }
    }
    private final JobService jobs;
    private final JobRepository jobRepository;
    private final AssetRepository assets;
    private final PipelineService pipelines;
    private final PipelineVersionRepository versions;
    private final StepRunRepository steps;
    private final IdempotencyService idempotency;
    private final OutboxService outbox;
    private final RunAttemptRepository attempts;
    private final WebhookEndpointRepository webhookEndpoints;
    private final com.fasterxml.jackson.databind.ObjectMapper objectMapper;
    private final com.sluice.api.governance.GovernanceDecisionService governanceDecisions;

    @org.springframework.beans.factory.annotation.Autowired
    public RunService(JobService jobs, JobRepository jobRepository, AssetRepository assets,
                      PipelineService pipelines, PipelineVersionRepository versions,
                      StepRunRepository steps, IdempotencyService idempotency, OutboxService outbox,
                      RunAttemptRepository attempts, WebhookEndpointRepository webhookEndpoints,
                      com.fasterxml.jackson.databind.ObjectMapper objectMapper,
                      com.sluice.api.governance.GovernanceDecisionService governanceDecisions) {
        this.jobs = jobs;
        this.jobRepository = jobRepository;
        this.assets = assets;
        this.pipelines = pipelines;
        this.versions = versions;
        this.steps = steps;
        this.idempotency = idempotency;
        this.outbox = outbox;
        this.attempts = attempts;
        this.webhookEndpoints = webhookEndpoints;
        this.objectMapper = objectMapper;
        this.governanceDecisions = governanceDecisions;
    }

    public RunService(JobService jobs, JobRepository jobRepository, AssetRepository assets,
                      PipelineService pipelines, PipelineVersionRepository versions,
                      StepRunRepository steps, IdempotencyService idempotency, OutboxService outbox) {
        this(jobs, jobRepository, assets, pipelines, versions, steps, idempotency, outbox, null, null,
                new com.fasterxml.jackson.databind.ObjectMapper(), null);
    }

    @Transactional
    public Job create(CreateRunRequest request, String idempotencyKey, ProjectContext context) {
        validate(request, idempotencyKey);
        String fingerprint = idempotency.hash(fingerprint(request));
        UUID requestedRunId = UUID.randomUUID();
        IdempotencyRecord claim = idempotency.claim(context.getProjectId(), IdempotencyService.RUN_CREATE,
                idempotencyKey, fingerprint, requestedRunId);
        if (claim != null && !claim.getResourceId().equals(requestedRunId)) {
            return jobRepository.findByIdAndProjectId(claim.getResourceId(), context.getProjectId())
                    .orElseThrow(() -> new IllegalStateException("Idempotent run resource no longer exists"));
        }

        PipelineVersion version = pipelines.resolvePublishedVersion(
                request.pipeline(), request.alias(), request.version(), context);
        UUID webhookEndpointId = request.callback() == null ? null : request.callback().webhookEndpointId();
        if (webhookEndpointId != null && webhookEndpoints != null) {
            webhookEndpoints.findByIdAndProjectId(webhookEndpointId, context.getProjectId())
                    .orElseThrow(() -> new IllegalArgumentException("Webhook endpoint not found"));
        }
        Job job = webhookEndpointId == null
                ? jobs.createJobForVersion(requestedRunId, request.inputAssetId(), version, context)
                : jobs.createJobForVersion(requestedRunId, request.inputAssetId(), version, webhookEndpointId, context);
        createPlannedSteps(job, version.getDefinition());
        OutboxEvent event = outbox.createRunQueuedEvent(job);
        outbox.publishAfterCommit(event, new JobMessage(job.getId(), job.getAssetId(), org.slf4j.MDC.get("requestId")));
        return job;
    }

    /** Keeps deprecated upload-and-run endpoints durable while new clients use separate uploads and runs. */
    @Transactional
    public Job createLegacy(UUID assetId, UUID pipelineId, ProjectContext context) {
        PipelineVersion version = pipelines.getLatestPublishedVersion(pipelineId, context)
                .orElseThrow(() -> new IllegalArgumentException("No published version found for pipeline: " + pipelineId));
        Job job = jobs.createJobForVersion(assetId, version, context);
        createPlannedSteps(job, version.getDefinition());
        OutboxEvent event = outbox.createRunQueuedEvent(job);
        outbox.publishAfterCommit(event, new JobMessage(job.getId(), job.getAssetId(), org.slf4j.MDC.get("requestId")));
        return job;
    }

    @Transactional(readOnly = true)
    public Page<RunResponse> list(ProjectContext context, Pageable pageable) {
        return list(context, pageable, RunFilters.empty());
    }

    @Transactional(readOnly = true)
    public Page<RunResponse> list(ProjectContext context, Pageable pageable, RunFilters filters) {
        Page<Job> page = jobRepository.searchRuns(
                context.getProjectId(),
                filters.status() != null, filters.status() == null ? com.sluice.api.job.domain.JobStatus.QUEUED : filters.status(),
                filters.pipeline() != null, filters.pipeline() == null ? "" : filters.pipeline(),
                filters.from() != null, filters.from() == null ? Instant.EPOCH : filters.from(),
                filters.to() != null, filters.to() == null ? Instant.EPOCH : filters.to(),
                filters.governanceOnly(),
                filters.decision() != null, filters.decision() == null ? com.sluice.api.governance.GovernanceDecisionValue.ALLOW : filters.decision(),
                pageable);
        return new org.springframework.data.domain.PageImpl<>(
                toResponses(page.getContent(), context), page.getPageable(), page.getTotalElements());
    }

    @Transactional(readOnly = true)
    public Optional<RunResponse> get(UUID id, ProjectContext context) {
        return jobRepository.findByIdAndProjectId(id, context.getProjectId())
                .map(job -> toResponses(List.of(job), context).get(0));
    }

    @Transactional(readOnly = true)
    public List<AssetResponse> outputs(UUID id, ProjectContext context) {
        Job job = jobRepository.findByIdAndProjectId(id, context.getProjectId())
                .orElseThrow(() -> new IllegalArgumentException("Run not found"));
        return assets.findByProducingJobIdAndProjectId(job.getId(), context.getProjectId()).stream()
                .map(AssetResponse::from)
                .toList();
    }

    /** Builds responses for a whole page with one query per relation instead of several per run. */
    private List<RunResponse> toResponses(List<Job> jobList, ProjectContext context) {
        if (jobList.isEmpty()) return List.of();
        List<UUID> jobIds = jobList.stream().map(Job::getId).toList();
        List<UUID> versionIds = jobList.stream().map(Job::getPipelineVersionId)
                .filter(java.util.Objects::nonNull).distinct().toList();
        java.util.Map<UUID, PipelineVersion> versionById = new java.util.HashMap<>();
        if (!versionIds.isEmpty()) {
            for (PipelineVersion version : versions.findAllWithPipelineByIdIn(versionIds)) {
                versionById.put(version.getId(), version);
            }
        }
        java.util.Map<UUID, List<StepRun>> stepsByJob = new java.util.HashMap<>();
        for (StepRun step : steps.findByJobIdInOrderByStepIndexAsc(jobIds)) {
            stepsByJob.computeIfAbsent(step.getJobId(), key -> new ArrayList<>()).add(step);
        }
        java.util.Map<UUID, List<Asset>> outputsByJob = new java.util.HashMap<>();
        for (Asset asset : assets.findByProducingJobIdInAndProjectId(jobIds, context.getProjectId())) {
            outputsByJob.computeIfAbsent(asset.getProducingJobId(), key -> new ArrayList<>()).add(asset);
        }
        java.util.Map<UUID, List<com.sluice.api.job.domain.RunAttempt>> attemptsByJob = new java.util.HashMap<>();
        if (attempts != null) {
            for (com.sluice.api.job.domain.RunAttempt attempt : attempts.findByJobIdInOrderByAttemptNumberAsc(jobIds)) {
                attemptsByJob.computeIfAbsent(attempt.getJobId(), key -> new ArrayList<>()).add(attempt);
            }
        }
        java.util.Map<UUID, com.sluice.api.governance.GovernanceDecision> latestGovernance =
                governanceDecisions == null ? java.util.Map.of() : governanceDecisions.latestByJobIds(jobIds);

        List<RunResponse> responses = new ArrayList<>(jobList.size());
        for (Job job : jobList) {
            PipelineVersion version = job.getPipelineVersionId() == null ? null
                    : versionById.get(job.getPipelineVersionId());
            RunResponse.PipelineReference pipeline = version == null ? null
                    : new RunResponse.PipelineReference(version.getPipeline().getSlug(), version.getVersionNumber());
            List<RunResponse.StepResponse> plannedSteps = stepsByJob.getOrDefault(job.getId(), List.of()).stream()
                    .map(RunResponse.StepResponse::from).toList();
            List<AssetResponse> outputs = outputsByJob.getOrDefault(job.getId(), List.of()).stream()
                    .map(AssetResponse::from)
                    .toList();
            Long queueWait = job.getProcessingStartedAt() == null ? null
                    : java.time.Duration.between(job.getQueuedAt(), job.getProcessingStartedAt()).toMillis();
            Long processing = job.getProcessingStartedAt() == null || job.getProcessingCompletedAt() == null ? null
                    : java.time.Duration.between(job.getProcessingStartedAt(), job.getProcessingCompletedAt()).toMillis();
            List<RunResponse.AttemptResponse> attemptResponses = attemptsByJob.getOrDefault(job.getId(), List.of()).stream()
                    .map(attempt -> new RunResponse.AttemptResponse(attempt.getAttemptNumber(), attempt.getStatus(),
                            attempt.getStartedAt(), attempt.getCompletedAt(), attempt.getErrorCode() == null ? null
                            : new RunResponse.ErrorResponse(attempt.getErrorCode(), attempt.getErrorMessage()),
                            attempt.getTransientFailure())).toList();
            com.sluice.api.governance.GovernanceDecision decision = latestGovernance.get(job.getId());
            RunResponse.GovernanceResponse governance = decision == null ? null
                    : new RunResponse.GovernanceResponse(
                            decision.getDecision().name(), decision.getPolicyVersion(), decision.getProvider(),
                            decision.getModelVersion(), decision.getCategoryScores(), decision.getReasonCodes());
            responses.add(new RunResponse(job.getId(), job.getStatus().name(),
                    pipeline,
                    job.getAssetId(), plannedSteps, outputs, job.getCreatedAt(), job.getUpdatedAt(),
                    new RunResponse.Metrics(queueWait, processing, job.getInputBytes(), job.getOutputBytes(),
                            job.getBytesSaved(), job.getCompressionRatio()),
                    job.getErrorCode() == null ? null : new RunResponse.ErrorResponse(job.getErrorCode(), job.getErrorMessage()),
                    attemptResponses, governance));
        }
        return responses;
    }

    private void createPlannedSteps(Job job, JsonNode definition) {
        if (definition == null || !definition.path("steps").isArray()) return;
        List<StepRun> planned = new ArrayList<>();
        int index = 0;
        for (JsonNode step : definition.path("steps")) {
            String processor = step.path("processor").asText(null);
            String processorVersion = step.path("version").asText(null);
            String stepId = step.path("id").asText(null);
            if (processor == null || processorVersion == null || stepId == null) {
                throw new IllegalArgumentException("Published pipeline contains an invalid step");
            }
            planned.add(new StepRun(UUID.randomUUID(), job.getId(), stepId, processor, processorVersion,
                    "PENDING", index++, objectMapper.createObjectNode()));
        }
        steps.saveAll(planned);
    }

    private String fingerprint(CreateRunRequest request) {
        return String.join("|", request.pipeline().trim(),
                request.alias() == null ? "" : request.alias().trim(),
                request.version() == null ? "" : request.version().toString(),
                request.inputAssetId().toString(),
                request.callback() == null || request.callback().webhookEndpointId() == null ? ""
                        : request.callback().webhookEndpointId().toString());
    }

    private void validate(CreateRunRequest request, String idempotencyKey) {
        if (request == null || request.pipeline() == null || request.pipeline().isBlank()) {
            throw new IllegalArgumentException("Pipeline slug is required");
        }
        if (request.inputAssetId() == null) throw new IllegalArgumentException("inputAssetId is required");
        if (request.version() != null && request.version() <= 0) throw new IllegalArgumentException("Pipeline version must be positive");
        if (idempotencyKey != null && idempotencyKey.isBlank()) throw new IllegalArgumentException("Idempotency-Key cannot be blank");
    }
}
