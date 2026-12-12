package com.sluice.api.asset.service;

import com.sluice.api.config.MediaSafetyException;
import com.sluice.api.pipeline.StreamMediaResource;
import com.sluice.api.pipeline.image.ImageProcessingGuard;
import com.sluice.api.pipeline.image.ImageTestFixtures;
import com.sluice.api.storage.StorageService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.http.HttpStatus;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MediaContentVerifierTest {

    @Test
    void acceptsPdfMagicAndRejectsMislabeledPdfBytes() {
        assertDoesNotThrow(() -> verifier("%PDF-1.7\nbody".getBytes(StandardCharsets.US_ASCII))
                .verify("blob", "application/pdf"));
        assertThrows(MediaSafetyException.class, () -> verifier("not a pdf".getBytes(StandardCharsets.US_ASCII))
                .verify("blob", "application/pdf"));
    }

    @Test
    void acceptsStructuredIsoBmffHeaderAndRejectsMislabeledMp4Bytes() {
        byte[] mp4 = new byte[] {
                0, 0, 0, 24, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm', 0, 0, 2, 0,
                'i', 's', 'o', 'm', 'm', 'p', '4', '2'
        };
        assertDoesNotThrow(() -> verifier(mp4).verify("blob", "video/mp4"));
        assertThrows(MediaSafetyException.class, () -> verifier("arbitrary bytes".getBytes(StandardCharsets.US_ASCII))
                .verify("blob", "video/mp4"));
    }

    @Test
    void rejectsTypesWithoutAnImplementedVerifier() {
        assertThrows(MediaSafetyException.class, () -> verifier(new byte[] { 1, 2, 3 })
                .verify("blob", "application/zip"));
    }

    @Test
    @Timeout(5)
    void rejectsPngBombWithoutDecodingIt() throws Exception {
        byte[] bomb = ImageTestFixtures.pngDeclaring(60_000, 60_000);
        MediaSafetyException failure = assertThrows(MediaSafetyException.class,
                () -> verifier(bomb).verify("blob", "image/png"));
        assertEquals("Uploaded image dimensions exceed the configured safety limits", failure.getMessage());
        assertEquals(HttpStatus.UNSUPPORTED_MEDIA_TYPE, failure.status());
        assertThrows(MediaSafetyException.class,
                () -> verifier(ImageTestFixtures.pngDeclaring(10_001, 1)).verify("blob", "image/png"));
        assertThrows(MediaSafetyException.class,
                () -> verifier(ImageTestFixtures.pngDeclaring(10_000, 5_000)).verify("blob", "image/png"));
    }

    @Test
    void acceptsNormalImagesAndRejectsCorruptImages() throws Exception {
        assertDoesNotThrow(() -> verifier(ImageTestFixtures.encode(12, 8, "png")).verify("blob", "image/png"));
        assertDoesNotThrow(() -> verifier(ImageTestFixtures.encode(12, 8, "jpg")).verify("blob", "image/jpeg"));
        MediaSafetyException failure = assertThrows(MediaSafetyException.class,
                () -> verifier(ImageTestFixtures.pngWithGarbageData(10, 10)).verify("blob", "image/png"));
        assertEquals("Uploaded image could not be decoded", failure.getMessage());
        assertThrows(MediaSafetyException.class,
                () -> verifier("not an image".getBytes(StandardCharsets.US_ASCII)).verify("blob", "image/png"));
    }

    @Test
    void pdfAndMp4UseARangedHeaderReadInsteadOfAFullDownload() throws Exception {
        StorageService storage = mock(StorageService.class);
        when(storage.readHeader("blob", 4096)).thenReturn("%PDF-1.7\nbody".getBytes(StandardCharsets.US_ASCII));
        MediaContentVerifier verifier = new MediaContentVerifier(storage,
                new ImageProcessingGuard(50_000_000, 50_000_000, 40_000_000, 10_000, 30_000), 2, 10_000);
        assertDoesNotThrow(() -> verifier.verify("blob", "application/pdf"));
        org.mockito.Mockito.verify(storage).readHeader("blob", 4096);
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.never()).downloadFile(org.mockito.ArgumentMatchers.any());
        // Unreadable bytes are the upload's fault; a storage failure is not and must stay retryable, exactly as
        // when the whole blob was downloaded.
        when(storage.readHeader("blob", 4096)).thenThrow(new java.io.IOException("truncated"));
        MediaSafetyException failure = assertThrows(MediaSafetyException.class,
                () -> verifier.verify("blob", "video/mp4"));
        assertEquals("Uploaded media could not be inspected", failure.getMessage());
        org.mockito.Mockito.reset(storage);
        when(storage.readHeader("blob", 4096)).thenThrow(new RuntimeException("Failed to download blob for processing"));
        RuntimeException storageFailure = assertThrows(RuntimeException.class,
                () -> verifier.verify("blob", "video/mp4"));
        assertEquals("Failed to download blob for processing", storageFailure.getMessage());
    }

    @Test
    void pdfMagicOnlyCountsWithinTheFirstKilobyteOfALargeHeader() {
        byte[] late = new byte[5000];
        System.arraycopy("%PDF-".getBytes(StandardCharsets.US_ASCII), 0, late, 2000, 5);
        assertThrows(MediaSafetyException.class, () -> verifier(late).verify("blob", "application/pdf"));
        byte[] early = new byte[5000];
        System.arraycopy("%PDF-".getBytes(StandardCharsets.US_ASCII), 0, early, 1000, 5);
        assertDoesNotThrow(() -> verifier(early).verify("blob", "application/pdf"));
    }

    @Test
    void verifiesFileBackedImagesInPlace() throws Exception {
        java.io.File file = java.io.File.createTempFile("verify-", ".png");
        try {
            java.nio.file.Files.write(file.toPath(), ImageTestFixtures.encode(12, 8, "png"));
            StorageService storage = mock(StorageService.class);
            when(storage.downloadFile("blob")).thenReturn(new com.sluice.api.pipeline.FileMediaResource(file, "image/png"));
            MediaContentVerifier verifier = new MediaContentVerifier(storage,
                    new ImageProcessingGuard(50_000_000, 50_000_000, 40_000_000, 10_000, 30_000), 2, 10_000);
            assertDoesNotThrow(() -> verifier.verify("blob", "image/png"));
            assertEquals(false, file.exists(), "temp file is cleaned up after verification");
        } finally {
            file.delete();
        }
    }

    private MediaContentVerifier verifier(byte[] bytes) throws Exception {
        StorageService storage = mock(StorageService.class);
        when(storage.downloadFile("blob")).thenReturn(new StreamMediaResource(new ByteArrayInputStream(bytes), bytes.length));
        when(storage.readHeader(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyInt()))
                .thenCallRealMethod();
        return new MediaContentVerifier(storage,
                new ImageProcessingGuard(50_000_000, 50_000_000, 40_000_000, 10_000, 30_000), 2, 10_000);
    }

    private MediaContentVerifier verifier(ImageProcessingGuard guard, int permits, long timeoutMillis) throws Exception {
        StorageService storage = mock(StorageService.class);
        byte[] bytes = new byte[] { 1, 2, 3 };
        when(storage.downloadFile("blob")).thenAnswer(invocation ->
                new StreamMediaResource(new ByteArrayInputStream(bytes), bytes.length));
        when(storage.readHeader(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyInt()))
                .thenCallRealMethod();
        return new MediaContentVerifier(storage, guard, permits, timeoutMillis);
    }

    @Test
    @Timeout(20)
    void reportsRetryable503WhenAllImagePermitsAreHeld() throws Exception {
        CountDownLatch inspecting = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ImageProcessingGuard guard = mock(ImageProcessingGuard.class);
        when(guard.inspect(any())).thenAnswer(invocation -> {
            inspecting.countDown();
            release.await(15, TimeUnit.SECONDS);
            return new ImageProcessingGuard.ImageProbe(1, 1, "png");
        });
        MediaContentVerifier verifier = verifier(guard, 1, 50);
        ExecutorService executor = Executors.newSingleThreadExecutor();
        try {
            Future<?> holder = executor.submit(() -> verifier.verify("blob", "image/png"));
            assertTrue(inspecting.await(5, TimeUnit.SECONDS));

            MediaSafetyException busy = assertThrows(MediaSafetyException.class,
                    () -> verifier.verify("blob", "image/png"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, busy.status());
            assertEquals("media_verification_busy", busy.code());
            assertEquals("Media verification is busy; retry the completion request", busy.getMessage());
            // Non-image types never need a permit: the dummy bytes fail the PDF check (415), not the permit (503).
            MediaSafetyException pdf = assertThrows(MediaSafetyException.class,
                    () -> verifier.verify("blob", "application/pdf"));
            assertEquals(HttpStatus.UNSUPPORTED_MEDIA_TYPE, pdf.status());
            assertTrue(!holder.isDone());
        } finally {
            release.countDown();
            executor.shutdown();
            assertTrue(executor.awaitTermination(5, TimeUnit.SECONDS));
        }
        // Once the holder finishes the permit is free again.
        assertDoesNotThrow(() -> verifier.verify("blob", "image/png"));
    }

    @Test
    void interruptedWaitReportsBusyAndKeepsInterruptFlag() throws Exception {
        CountDownLatch inspecting = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ImageProcessingGuard guard = mock(ImageProcessingGuard.class);
        when(guard.inspect(any())).thenAnswer(invocation -> {
            inspecting.countDown();
            release.await(15, TimeUnit.SECONDS);
            return new ImageProcessingGuard.ImageProbe(1, 1, "png");
        });
        MediaContentVerifier verifier = verifier(guard, 1, 10_000);
        ExecutorService executor = Executors.newSingleThreadExecutor();
        try {
            executor.submit(() -> verifier.verify("blob", "image/png"));
            assertTrue(inspecting.await(5, TimeUnit.SECONDS));
            Thread.currentThread().interrupt();
            MediaSafetyException busy = assertThrows(MediaSafetyException.class,
                    () -> verifier.verify("blob", "image/png"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, busy.status());
            assertTrue(Thread.interrupted(), "interrupt flag must be restored");
        } finally {
            release.countDown();
            executor.shutdown();
            assertTrue(executor.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void releasesPermitAfterEverySuccessfulVerification() throws Exception {
        ImageProcessingGuard guard = mock(ImageProcessingGuard.class);
        when(guard.inspect(any())).thenReturn(new ImageProcessingGuard.ImageProbe(1, 1, "png"));
        MediaContentVerifier verifier = verifier(guard, 1, 50);
        for (int attempt = 0; attempt < 5; attempt++) {
            assertDoesNotThrow(() -> verifier.verify("blob", "image/png"));
        }
    }

    @Test
    void releasesPermitWhenInspectFails() throws Exception {
        ImageProcessingGuard guard = mock(ImageProcessingGuard.class);
        when(guard.inspect(any()))
                .thenThrow(new IllegalArgumentException("corrupt"))
                .thenThrow(new ImageProcessingGuard.ImageLimitExceededException("too big"))
                .thenThrow(new IllegalStateException("unexpected"))
                .thenReturn(new ImageProcessingGuard.ImageProbe(1, 1, "png"));
        MediaContentVerifier verifier = verifier(guard, 1, 50);
        for (int attempt = 0; attempt < 3; attempt++) {
            MediaSafetyException failure = assertThrows(MediaSafetyException.class,
                    () -> verifier.verify("blob", "image/png"));
            assertEquals(HttpStatus.UNSUPPORTED_MEDIA_TYPE, failure.status());
        }
        assertDoesNotThrow(() -> verifier.verify("blob", "image/png"));
    }

    @Test
    void clampsConfiguredPermitsIntoSupportedRange() {
        ImageProcessingGuard guard = mock(ImageProcessingGuard.class);
        when(guard.inspect(any())).thenReturn(new ImageProcessingGuard.ImageProbe(1, 1, "png"));
        assertDoesNotThrow(() -> verifier(guard, 0, 50).verify("blob", "image/png"));
        assertDoesNotThrow(() -> verifier(guard, -5, 50).verify("blob", "image/png"));
        assertDoesNotThrow(() -> verifier(guard, 1_000, 50).verify("blob", "image/png"));
    }
}
