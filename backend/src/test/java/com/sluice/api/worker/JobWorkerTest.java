package com.sluice.api.worker;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sluice.api.asset.domain.Asset;
import com.sluice.api.asset.repository.AssetRepository;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.job.service.JobService;
import com.sluice.api.messaging.dto.JobMessage;
import com.sluice.api.pipeline.MediaResource;
import com.sluice.api.pipeline.PipelineEngine;
import com.sluice.api.pipeline.PipelineResolver;
import com.sluice.api.pipeline.ProcessingContext;
import com.sluice.api.pipeline.domain.PipelineVersion;
import com.sluice.api.pipeline.image.InvalidMediaException;
import com.sluice.api.pipeline.repository.PipelineVersionRepository;
import com.sluice.api.storage.StorageService;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.ArgumentMatchers.eq;
import org.mockito.ArgumentCaptor;
import com.sluice.api.step.service.StepRunService;

class JobWorkerTest {

    @Test
    void duplicateDeliveryOfATerminalRunDoesNotExecuteAgain() throws Exception {
        UUID jobId = UUID.randomUUID();
        Job completed = new Job(jobId, UUID.randomUUID(), JobStatus.COMPLETED,
                Instant.now(), Instant.now(), UUID.randomUUID());
        JobService jobs = mock(JobService.class);
        when(jobs.getJobSystem(jobId)).thenReturn(Optional.of(completed));
        PipelineEngine engine = mock(PipelineEngine.class);

        new JobWorker(jobs, mock(AssetRepository.class), mock(StorageService.class), engine,
                mock(PipelineVersionRepository.class), mock(PipelineResolver.class),
                mock(StepRunService.class), mock(OutputReconciliationService.class))
                .processJob(new JobMessage(jobId, completed.getAssetId()));

        verify(jobs, never()).claimQueuedJob(any());
        verifyNoInteractions(engine);
    }

    @Test
    void rejectsAMessageWhoseAssetDoesNotMatchTheDurableRunBeforeClaiming() {
        UUID jobId = UUID.randomUUID();
        UUID durableAssetId = UUID.randomUUID();
        Job queued = new Job(jobId, durableAssetId, JobStatus.QUEUED,
                Instant.now(), Instant.now(), UUID.randomUUID());
        JobService jobs = mock(JobService.class);
        AssetRepository assets = mock(AssetRepository.class);
        when(jobs.getJobSystem(jobId)).thenReturn(Optional.of(queued));

        JobWorker worker = new JobWorker(jobs, assets, mock(StorageService.class), mock(PipelineEngine.class),
                mock(PipelineVersionRepository.class), mock(PipelineResolver.class),
                mock(StepRunService.class), mock(OutputReconciliationService.class));

        PermanentProcessingException failure = assertThrows(PermanentProcessingException.class,
                () -> worker.processJob(new JobMessage(jobId, UUID.randomUUID())));

        assertEquals("queue_asset_mismatch", failure.getCode());
        verify(jobs, never()).claimQueuedJob(any());
        verifyNoInteractions(assets);
    }

    @Test
    void transientFailureRecordsDurableRetryWaitInsteadOfLeakingTheException() throws Exception {
        FailureFixture fixture = new FailureFixture();
        doThrow(new java.io.IOException("storage unavailable")).when(fixture.engine)
                .execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class), any());

        fixture.worker().processJob(new JobMessage(fixture.jobId, fixture.assetId));

        verify(fixture.jobs).scheduleRetry(eq(fixture.jobId), eq("storage_unavailable"),
                eq("Processing will be retried"), any(java.time.Duration.class));
        verify(fixture.jobs, never()).failJobSystem(any(), any(), any());
    }

    @Test
    void permanentFailureMovesRunToFailedWithoutRetry() throws Exception {
        FailureFixture fixture = new FailureFixture();
        doThrow(new IllegalArgumentException("invalid media")).when(fixture.engine)
                .execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class), any());

        fixture.worker().processJob(new JobMessage(fixture.jobId, fixture.assetId));

        verify(fixture.jobs).failJobSystem(fixture.jobId, "invalid_processing_input",
                "Processing failed permanently");
        verify(fixture.jobs, never()).scheduleRetry(any(), any(), any(), any());
    }

    @Test
    void anUndecodableImageFailsPermanentlyAsInvalidMediaNotStorageUnavailable() throws Exception {
        FailureFixture fixture = new FailureFixture();
        doThrow(new InvalidMediaException("Image input cannot be decoded")).when(fixture.engine)
                .execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class), any());

        fixture.worker().processJob(new JobMessage(fixture.jobId, fixture.assetId));

        verify(fixture.jobs).failJobSystem(fixture.jobId, "invalid_media", "Processing failed permanently");
        verify(fixture.jobs, never()).scheduleRetry(any(), any(), any(), any());
    }

    @Test
    void aCodecIoFailureIsInvalidMediaButAPlainIoFailureStaysTransient() throws Exception {
        FailureFixture codec = new FailureFixture();
        doThrow(new javax.imageio.IIOException("Error reading PNG image data")).when(codec.engine)
                .execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class), any());
        codec.worker().processJob(new JobMessage(codec.jobId, codec.assetId));
        verify(codec.jobs).failJobSystem(codec.jobId, "invalid_media", "Processing failed permanently");
        verify(codec.jobs, never()).scheduleRetry(any(), any(), any(), any());

        FailureFixture storage = new FailureFixture();
        doThrow(new java.io.IOException("connection reset")).when(storage.engine)
                .execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class), any());
        storage.worker().processJob(new JobMessage(storage.jobId, storage.assetId));
        verify(storage.jobs).scheduleRetry(eq(storage.jobId), eq("storage_unavailable"), any(), any());
        verify(storage.jobs, never()).failJobSystem(any(), any(), any());
    }

    @Test
    void aTruncatedJpegAndRandomBytesNamedPngFailPermanentlyWithoutRetries(@org.junit.jupiter.api.io.TempDir
                                                                         java.nio.file.Path directory)
            throws Exception {
        java.nio.file.Path truncated = directory.resolve("cut-short.jpg");
        java.nio.file.Files.write(truncated, com.sluice.api.pipeline.image.ImageTestFixtures.truncatedJpeg());
        java.nio.file.Path noise = directory.resolve("noise.png");
        java.nio.file.Files.write(noise, com.sluice.api.pipeline.image.ImageTestFixtures.randomBytes(4096));

        for (java.nio.file.Path file : List.of(truncated, noise)) {
            FailureFixture fixture = new FailureFixture();
            String mime = file.equals(truncated) ? "image/jpeg" : "image/png";
            when(fixture.storage.downloadFile("blob-url"))
                    .thenReturn(new com.sluice.api.pipeline.FileMediaResource(file.toFile(), mime));
            // The real resize processor and image guard decide what the failure is, not a stubbed exception.
            org.mockito.Mockito.doAnswer(invocation -> new com.sluice.api.pipeline.processor.ResizeProcessor(
                            new com.sluice.api.pipeline.image.ImageProcessingGuard(
                                    5_000_000, 5_000_000, 2_000_000, 2000, 30_000))
                    .process(invocation.getArgument(1), null))
                    .when(fixture.engine).execute(any(com.sluice.api.pipeline.Pipeline.class),
                            any(ProcessingContext.class), any());

            fixture.worker().processJob(new JobMessage(fixture.jobId, fixture.assetId));

            verify(fixture.jobs).failJobSystem(fixture.jobId, "invalid_media", "Processing failed permanently");
            verify(fixture.jobs, never()).scheduleRetry(any(), any(), any(), any());
        }
    }

    @Test
    void aProcessorSwitchedOffAfterQueueingFailsThePermanentlyWithoutRunning() throws Exception {
        FailureFixture fixture = new FailureFixture();
        doThrow(new com.sluice.api.pipeline.ProcessorDisabledException("Processor release is not enabled: resize@2.0.0"))
                .when(fixture.resolver).requireEnabledForProject(eq(fixture.projectId), any());

        fixture.worker().processJob(new JobMessage(fixture.jobId, fixture.assetId));

        verify(fixture.jobs).failJobSystem(fixture.jobId, "processor_disabled",
                "A processor used by this pipeline is disabled");
        verify(fixture.jobs, never()).scheduleRetry(any(), any(), any(), any());
        verifyNoInteractions(fixture.engine);
    }

    @Test
    void aGloballyDisabledProcessorSurfacingFromTheResolverIsAlsoProcessorDisabled() throws Exception {
        FailureFixture fixture = new FailureFixture();
        when(fixture.resolver.resolve(any())).thenThrow(
                new com.sluice.api.pipeline.ProcessorDisabledException("Processor release is globally disabled"));

        fixture.worker().processJob(new JobMessage(fixture.jobId, fixture.assetId));

        verify(fixture.jobs).failJobSystem(eq(fixture.jobId), eq("processor_disabled"), any());
        verify(fixture.jobs, never()).scheduleRetry(any(), any(), any(), any());
    }

    @Test
    void blockedGovernanceDecisionProducesNoNormalOutput() throws Exception {
        FailureFixture fixture = new FailureFixture();
        StepRunService stepRuns = mock(StepRunService.class);
        OutputReconciliationService outputs = mock(OutputReconciliationService.class);
        org.mockito.Mockito.doAnswer(invocation -> {
            ProcessingContext context = invocation.getArgument(1);
            context.getAttributes().put(
                    com.sluice.api.pipeline.processor.ContentSafetyProcessor.DECISION_FACT, "BLOCK");
            return null;
        }).when(fixture.engine).execute(any(com.sluice.api.pipeline.Pipeline.class),
                any(ProcessingContext.class), any());

        new JobWorker(fixture.jobs, fixture.assets, fixture.storage, fixture.engine, fixture.versions,
                fixture.resolver, stepRuns, outputs, mock(com.sluice.api.governance.GovernanceDecisionService.class))
                .processJob(new JobMessage(fixture.jobId, fixture.assetId));

        verify(fixture.jobs).failJobSystem(fixture.jobId, "governance_blocked",
                "Content was blocked by governance policy");
        verifyNoInteractions(outputs);
        verify(fixture.jobs, never()).completeJobSystem(any(), org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.anyLong(), any());
    }

    @Test
    void processingFailureRequeuesRethrowsAndCleansResource() throws Exception {
        UUID jobId = UUID.randomUUID();
        UUID assetId = UUID.randomUUID();
        UUID projectId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        Instant now = Instant.now();

        Job queued = new Job(jobId, assetId, JobStatus.QUEUED, now, now, projectId);
        Job running = new Job(jobId, assetId, JobStatus.RUNNING, now, now, projectId);
        running.setPipelineVersionId(versionId);
        Asset asset = new Asset(assetId, "input.png", 1, "image/png", "blob-url",
                Asset.UploadStatus.COMPLETED, now, projectId);
        PipelineVersion version = new PipelineVersion(versionId, null, 1, "PUBLISHED", "image/png",
                new ObjectMapper().readTree("{\"steps\":[]}"));

        JobService jobs = mock(JobService.class);
        AssetRepository assets = mock(AssetRepository.class);
        StorageService storage = mock(StorageService.class);
        PipelineEngine engine = mock(PipelineEngine.class);
        PipelineVersionRepository versions = mock(PipelineVersionRepository.class);
        PipelineResolver resolver = mock(PipelineResolver.class);
        TrackingResource resource = new TrackingResource();

        when(jobs.getJobSystem(jobId)).thenReturn(Optional.of(queued));
        when(jobs.claimQueuedJob(jobId)).thenReturn(Optional.of(running));
        when(assets.findByIdAndProjectId(assetId, projectId)).thenReturn(Optional.of(asset));
        when(storage.downloadFile("blob-url")).thenReturn(resource);
        when(versions.findById(versionId)).thenReturn(Optional.of(version));
        when(resolver.resolve(version.getDefinition())).thenReturn(new com.sluice.api.pipeline.Pipeline(List.of()));
        doThrow(new IllegalStateException("processor failed"))
                .when(engine).execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class));

        JobWorker worker = new JobWorker(jobs, assets, storage, engine, versions, resolver);

        assertThrows(IllegalStateException.class, () -> worker.processJob(new JobMessage(jobId, assetId)));
        verify(jobs).requeueRunningJob(jobId);
        assertTrue(resource.cleaned);
    }

    @Test
    void recordsTheProducingJobOnDerivedAssets() throws Exception {
        UUID jobId = UUID.randomUUID();
        UUID assetId = UUID.randomUUID();
        UUID projectId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        Instant now = Instant.now();
        Job queued = new Job(jobId, assetId, JobStatus.QUEUED, now, now, projectId);
        Job running = new Job(jobId, assetId, JobStatus.RUNNING, now, now, projectId);
        running.setPipelineVersionId(versionId);
        Asset asset = new Asset(assetId, "input.png", 1, "image/png", "blob-url",
                Asset.UploadStatus.COMPLETED, now, projectId);
        PipelineVersion version = new PipelineVersion(versionId, null, 1, "PUBLISHED", "image/png",
                new ObjectMapper().readTree("{\"steps\":[]}"));

        JobService jobs = mock(JobService.class);
        AssetRepository assets = mock(AssetRepository.class);
        StorageService storage = mock(StorageService.class);
        PipelineEngine engine = mock(PipelineEngine.class);
        PipelineVersionRepository versions = mock(PipelineVersionRepository.class);
        PipelineResolver resolver = mock(PipelineResolver.class);
        TrackingResource input = new TrackingResource();
        java.io.File output = java.nio.file.Files.createTempFile("sluice-output-", ".webp").toFile();
        java.nio.file.Files.writeString(output.toPath(), "output");

        when(jobs.getJobSystem(jobId)).thenReturn(Optional.of(queued));
        when(jobs.claimQueuedJob(jobId)).thenReturn(Optional.of(running));
        when(assets.findByIdAndProjectId(assetId, projectId)).thenReturn(Optional.of(asset));
        when(storage.downloadFile("blob-url")).thenReturn(input);
        when(versions.findById(versionId)).thenReturn(Optional.of(version));
        when(resolver.resolve(version.getDefinition())).thenReturn(new com.sluice.api.pipeline.Pipeline(List.of()));
        when(storage.uploadFile(any(), any(), any(), org.mockito.ArgumentMatchers.anyLong())).thenReturn("derived-url");
        org.mockito.Mockito.doAnswer(invocation -> {
            ProcessingContext context = invocation.getArgument(1);
            context.setCurrentResource(new com.sluice.api.pipeline.FileMediaResource(output, "image/webp"));
            return null;
        }).when(engine).execute(any(com.sluice.api.pipeline.Pipeline.class), any(ProcessingContext.class));

        new JobWorker(jobs, assets, storage, engine, versions, resolver).processJob(new JobMessage(jobId, assetId));

        ArgumentCaptor<Asset> derived = ArgumentCaptor.forClass(Asset.class);
        verify(assets).save(derived.capture());
        assertEquals(jobId, derived.getValue().getProducingJobId());
        assertEquals(asset, derived.getValue().getParentAsset());
    }

    private static class TrackingResource implements MediaResource {
        private boolean cleaned;

        @Override
        public InputStream getInputStream() {
            return new ByteArrayInputStream(new byte[0]);
        }

        @Override
        public long getSize() {
            return 0;
        }

        @Override
        public void cleanup() {
            cleaned = true;
        }
    }

    private static class FailureFixture {
        final UUID jobId = UUID.randomUUID();
        final UUID assetId = UUID.randomUUID();
        final UUID projectId = UUID.randomUUID();
        final UUID versionId = UUID.randomUUID();
        final JobService jobs = mock(JobService.class);
        final AssetRepository assets = mock(AssetRepository.class);
        final StorageService storage = mock(StorageService.class);
        final PipelineEngine engine = mock(PipelineEngine.class);
        final PipelineVersionRepository versions = mock(PipelineVersionRepository.class);
        final PipelineResolver resolver = mock(PipelineResolver.class);

        FailureFixture() throws Exception {
            Job queued = new Job(jobId, assetId, JobStatus.QUEUED, Instant.now(), Instant.now(), projectId);
            Job running = new Job(jobId, assetId, JobStatus.RUNNING, Instant.now(), Instant.now(), projectId);
            running.setPipelineVersionId(versionId);
            Asset asset = new Asset(assetId, "input.png", 1, "image/png", "blob-url",
                    Asset.UploadStatus.COMPLETED, Instant.now(), projectId);
            PipelineVersion version = new PipelineVersion(versionId, null, 1, "PUBLISHED", "image/png",
                    new ObjectMapper().readTree("{\"steps\":[]}"));
            when(jobs.getJobSystem(jobId)).thenReturn(Optional.of(queued));
            when(jobs.claimQueuedJob(jobId)).thenReturn(Optional.of(running));
            when(assets.findByIdAndProjectId(assetId, projectId)).thenReturn(Optional.of(asset));
            when(storage.downloadFile("blob-url")).thenReturn(new TrackingResource());
            when(versions.findById(versionId)).thenReturn(Optional.of(version));
            when(resolver.resolve(version.getDefinition())).thenReturn(new com.sluice.api.pipeline.Pipeline(List.of()));
        }

        JobWorker worker() {
            return new JobWorker(jobs, assets, storage, engine, versions, resolver,
                    mock(StepRunService.class), mock(OutputReconciliationService.class));
        }
    }
}
