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

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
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

    private MediaContentVerifier verifier(byte[] bytes) {
        StorageService storage = mock(StorageService.class);
        when(storage.downloadFile("blob")).thenReturn(new StreamMediaResource(new ByteArrayInputStream(bytes), bytes.length));
        return new MediaContentVerifier(storage,
                new ImageProcessingGuard(50_000_000, 50_000_000, 40_000_000, 10_000, 30_000));
    }
}
