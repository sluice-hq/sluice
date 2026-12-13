package com.sluice.api.pipeline.image;

import com.sluice.api.asset.domain.Asset;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.pipeline.FileMediaResource;
import com.sluice.api.pipeline.ProcessingContext;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Timeout(10)
class ImageProcessingGuardTest {
    @TempDir Path temporaryDirectory;
    private final ImageProcessingGuard guard = new ImageProcessingGuard(50_000_000, 50_000_000, 40_000_000, 10_000, 30_000);

    @Test
    @Timeout(5)
    void rejectsPngBombDeclaringSixtyThousandSquarePixelsBeforeDecoding() throws Exception {
        byte[] bomb = ImageTestFixtures.pngDeclaring(60_000, 60_000);
        assertTrue(bomb.length < 200);
        assertThrows(ImageProcessingGuard.ImageLimitExceededException.class, () -> guard.inspect(stream(bomb)));
    }

    @Test
    void rejectsDimensionsOverMaxDimensionAndOverMaxPixels() throws Exception {
        assertThrows(ImageProcessingGuard.ImageLimitExceededException.class,
                () -> guard.inspect(stream(ImageTestFixtures.pngDeclaring(10_001, 1))));
        // 10000x5000 = 50M pixels: within max-dimension but over the 40M pixel limit.
        assertThrows(ImageProcessingGuard.ImageLimitExceededException.class,
                () -> guard.inspect(stream(ImageTestFixtures.pngDeclaring(10_000, 5_000))));
    }

    @Test
    void acceptsNormalPngAndJpegAndReportsDimensions() throws Exception {
        ImageProcessingGuard.ImageProbe png = guard.inspect(stream(ImageTestFixtures.encode(13, 7, "png")));
        assertEquals(13, png.width());
        assertEquals(7, png.height());
        assertEquals("png", png.formatName().toLowerCase());

        ImageProcessingGuard.ImageProbe jpeg = guard.inspect(stream(ImageTestFixtures.encode(21, 9, "jpg")));
        assertEquals(21, jpeg.width());
        assertEquals(9, jpeg.height());
        assertTrue(jpeg.formatName().toLowerCase().contains("jpeg"));
    }

    @Test
    void acceptsLargeInLimitImageUsingSubsampledVerification() throws Exception {
        byte[] large = ImageTestFixtures.encode(3_000, 2_000, "png");
        ImageProcessingGuard.ImageProbe probe = guard.inspect(stream(large));
        assertEquals(3_000, probe.width());
        assertEquals(2_000, probe.height());
    }

    @Test
    void rejectsNonImagesAndCorruptOrTruncatedImages() throws Exception {
        assertThrows(IllegalArgumentException.class, () -> guard.inspect(stream("not an image".getBytes())));
        assertThrows(IllegalArgumentException.class,
                () -> guard.inspect(stream(ImageTestFixtures.pngWithGarbageData(10, 10))));
        byte[] valid = ImageTestFixtures.encode(200, 200, "png");
        byte[] truncated = Arrays.copyOf(valid, valid.length / 2);
        IllegalArgumentException failure = assertThrows(IllegalArgumentException.class,
                () -> guard.inspect(stream(truncated)));
        assertEquals("Image input cannot be decoded", failure.getMessage());
    }

    @Test
    void decodeMapsCodecFailuresToPermanentIllegalArgumentException() throws Exception {
        Path corrupt = temporaryDirectory.resolve("corrupt.png");
        Files.write(corrupt, ImageTestFixtures.pngWithGarbageData(10, 10));
        IllegalArgumentException failure = assertThrows(IllegalArgumentException.class,
                () -> guard.decode(context(corrupt, "image/png")));
        assertEquals("Image input cannot be decoded", failure.getMessage());
    }

    @Test
    void aTruncatedJpegIsPermanentlyInvalidMediaInsteadOfAHalfGreyImage() throws Exception {
        Path truncated = temporaryDirectory.resolve("cut-short.jpg");
        Files.write(truncated, ImageTestFixtures.truncatedJpeg());

        InvalidMediaException failure = assertThrows(InvalidMediaException.class,
                () -> guard.decode(context(truncated, "image/jpeg")));

        assertEquals("Image input cannot be decoded", failure.getMessage());
    }

    @Test
    void randomBytesNamedPngAreInvalidMedia() throws Exception {
        Path notAnImage = temporaryDirectory.resolve("photo.png");
        Files.write(notAnImage, ImageTestFixtures.randomBytes(4096));

        assertThrows(InvalidMediaException.class, () -> guard.decode(context(notAnImage, "image/png")));
        assertThrows(InvalidMediaException.class,
                () -> guard.inspect(stream(ImageTestFixtures.randomBytes(4096))));
    }

    @Test
    void aTruncatedPngIsInvalidMedia() throws Exception {
        byte[] valid = ImageTestFixtures.encode(200, 200, "png");
        Path truncated = temporaryDirectory.resolve("cut-short.png");
        Files.write(truncated, Arrays.copyOf(valid, valid.length / 2));

        assertThrows(InvalidMediaException.class, () -> guard.decode(context(truncated, "image/png")));
    }

    @Test
    void sizeLimitsStayPlainLimitFailuresAndNotInvalidMedia() throws Exception {
        Path bomb = temporaryDirectory.resolve("bomb.png");
        Files.write(bomb, ImageTestFixtures.pngDeclaring(60_000, 60_000));

        IllegalArgumentException failure = assertThrows(IllegalArgumentException.class,
                () -> guard.decode(context(bomb, "image/png")));

        assertTrue(failure instanceof ImageProcessingGuard.ImageLimitExceededException);
        assertTrue(!(failure instanceof InvalidMediaException));
    }

    @Test
    void fileBackedInspectionMatchesTheStreamBackedResultIncludingTrailingBytes(@TempDir Path dir) throws Exception {
        byte[] png = ImageTestFixtures.encode(13, 7, "png");
        Path webp = dir.resolve("a.webp");
        ImageEncoding.writeWebp(javax.imageio.ImageIO.read(new ByteArrayInputStream(png)), webp.toFile(), 82);
        byte[] webpBytes = Files.readAllBytes(webp);
        byte[] webpTrailing = Arrays.copyOf(webpBytes, webpBytes.length + 16);
        byte[][] samples = {png, webpBytes, webpTrailing, ImageTestFixtures.pngWithGarbageData(10, 10),
                "not an image".getBytes(), ImageTestFixtures.pngDeclaring(10_001, 1)};
        for (int index = 0; index < samples.length; index++) {
            Path file = dir.resolve("sample-" + index);
            byte[] sample = samples[index];
            Files.write(file, sample);
            String expected = outcome(() -> guard.inspect(stream(sample)));
            assertEquals(expected, outcome(() -> guard.inspectFile(file.toFile())), "sample " + index);
        }
    }

    private static String outcome(java.util.concurrent.Callable<ImageProcessingGuard.ImageProbe> call) {
        try {
            return String.valueOf(call.call());
        } catch (Exception exception) {
            return exception.getClass().getName() + ":" + exception.getMessage();
        }
    }

    private static ByteArrayInputStream stream(byte[] bytes) {
        return new ByteArrayInputStream(bytes);
    }

    private ProcessingContext context(Path path, String mime) {
        UUID project = UUID.randomUUID();
        UUID assetId = UUID.randomUUID();
        Job job = new Job(UUID.randomUUID(), assetId, JobStatus.RUNNING, Instant.now(), Instant.now(), project);
        Asset asset = new Asset(assetId, path.getFileName().toString(), path.toFile().length(), mime,
                path.toString(), Asset.UploadStatus.COMPLETED, Instant.now(), project);
        return new ProcessingContext(job, asset, new FileMediaResource(path.toFile(), mime));
    }
}
