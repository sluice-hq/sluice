package com.sluice.api.pipeline.image;

import com.sluice.api.asset.domain.Asset;
import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.pipeline.FileMediaResource;
import com.sluice.api.pipeline.ProcessingContext;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class ImageOrientationTest {
    private static final int WIDTH = 48;
    private static final int HEIGHT = 24;
    /** Source quadrant (0 TL, 1 TR, 2 BL, 3 BR) that shows at each corner once upright: TL, TR, BL, BR. */
    private static final int[][] UPRIGHT_CORNERS = {
            null,
            {0, 1, 2, 3},
            {1, 0, 3, 2},
            {3, 2, 1, 0},
            {2, 3, 0, 1},
            {0, 2, 1, 3},
            {2, 0, 3, 1},
            {3, 1, 2, 0},
            {1, 3, 0, 2}};

    @TempDir Path directory;
    private final ImageProcessingGuard guard = new ImageProcessingGuard(5_000_000, 5_000_000, 2_000_000, 2000, 30_000);

    @Test
    void orientationSixIsRotatedClockwiseSoThePhotoStandsUpright() throws Exception {
        ImageProcessingGuard.DecodedImage decoded = decode(ImageTestFixtures.quadrantJpeg(WIDTH, HEIGHT, 6));

        assertEquals(HEIGHT, decoded.width());
        assertEquals(WIDTH, decoded.height());
        assertEquals(HEIGHT, decoded.image().getWidth());
        assertEquals(WIDTH, decoded.image().getHeight());
        assertCorners(decoded.image(), 6);
    }

    @Test
    void orientationThreeIsTurnedHalfWayAndKeepsItsDimensions() throws Exception {
        ImageProcessingGuard.DecodedImage decoded = decode(ImageTestFixtures.quadrantJpeg(WIDTH, HEIGHT, 3));

        assertEquals(WIDTH, decoded.width());
        assertEquals(HEIGHT, decoded.height());
        assertCorners(decoded.image(), 3);
    }

    @Test
    void allEightOrientationsProduceTheUprightCorners() throws Exception {
        for (int orientation = 1; orientation <= 8; orientation++) {
            ImageProcessingGuard.DecodedImage decoded = decode(
                    ImageTestFixtures.quadrantJpeg(WIDTH, HEIGHT, orientation));
            boolean swapped = orientation >= 5;
            assertEquals(swapped ? HEIGHT : WIDTH, decoded.image().getWidth(), "width for " + orientation);
            assertEquals(swapped ? WIDTH : HEIGHT, decoded.image().getHeight(), "height for " + orientation);
            assertCorners(decoded.image(), orientation);
        }
    }

    @Test
    void aJpegWithoutExifIsLeftAsStored() throws Exception {
        ImageProcessingGuard.DecodedImage decoded = decode(ImageTestFixtures.quadrantJpeg(WIDTH, HEIGHT, 0));

        assertEquals(WIDTH, decoded.width());
        assertEquals(HEIGHT, decoded.height());
        assertCorners(decoded.image(), 1);
    }

    @Test
    void inspectionReportsTheDimensionsTheImageDisplaysAt() throws Exception {
        ImageProcessingGuard.ImageProbe sideways = guard.inspect(
                new ByteArrayInputStream(ImageTestFixtures.quadrantJpeg(WIDTH, HEIGHT, 8)));
        ImageProcessingGuard.ImageProbe flipped = guard.inspect(
                new ByteArrayInputStream(ImageTestFixtures.quadrantJpeg(WIDTH, HEIGHT, 2)));

        assertEquals(HEIGHT, sideways.width());
        assertEquals(WIDTH, sideways.height());
        assertEquals(WIDTH, flipped.width());
        assertEquals(HEIGHT, flipped.height());
    }

    @Test
    void outOfRangeOrTruncatedExifIsIgnored() {
        assertEquals(1, ImageOrientation.parseExifOrientation(null));
        assertEquals(1, ImageOrientation.parseExifOrientation("Exif\0\0".getBytes()));
        byte[] valid = exifSegment(6);
        assertEquals(6, ImageOrientation.parseExifOrientation(valid));
        assertEquals(1, ImageOrientation.parseExifOrientation(exifSegment(9)));
        assertEquals(1, ImageOrientation.parseExifOrientation(exifSegment(0)));
        assertEquals(1, ImageOrientation.parseExifOrientation(java.util.Arrays.copyOf(valid, 20)));
    }

    private static byte[] exifSegment(int orientation) {
        return java.nio.ByteBuffer.allocate(32)
                .put(new byte[] {'E', 'x', 'i', 'f', 0, 0})
                .put((byte) 'I').put((byte) 'I').putShort((short) 0x2A00).putInt(0x08000000)
                .putShort((short) 0x0100)
                .putShort((short) 0x1201).putShort((short) 0x0300).putInt(0x01000000)
                .putShort((short) (orientation << 8)).putShort((short) 0)
                .array();
    }

    private ImageProcessingGuard.DecodedImage decode(byte[] jpeg) throws Exception {
        Path file = Files.createTempFile(directory, "photo-", ".jpg");
        Files.write(file, jpeg);
        UUID project = UUID.randomUUID();
        UUID assetId = UUID.randomUUID();
        Job job = new Job(UUID.randomUUID(), assetId, JobStatus.RUNNING, Instant.now(), Instant.now(), project);
        Asset asset = new Asset(assetId, file.getFileName().toString(), jpeg.length, "image/jpeg",
                file.toString(), Asset.UploadStatus.COMPLETED, Instant.now(), project);
        return guard.decode(new ProcessingContext(job, asset, new FileMediaResource(file.toFile(), "image/jpeg")));
    }

    public static void assertCorners(BufferedImage image, int orientation) {
        int[] expected = UPRIGHT_CORNERS[orientation];
        int width = image.getWidth();
        int height = image.getHeight();
        int[][] points = {{width / 4, height / 4}, {width * 3 / 4, height / 4},
                {width / 4, height * 3 / 4}, {width * 3 / 4, height * 3 / 4}};
        String[] names = {"top-left", "top-right", "bottom-left", "bottom-right"};
        for (int corner = 0; corner < 4; corner++) {
            int actual = image.getRGB(points[corner][0], points[corner][1]) & 0xFFFFFF;
            int wanted = ImageTestFixtures.QUADRANT_COLORS[expected[corner]];
            assertTrue(close(actual, wanted), "orientation " + orientation + " " + names[corner] + " was "
                    + Integer.toHexString(actual) + " expected about " + Integer.toHexString(wanted));
        }
    }

    private static boolean close(int actual, int wanted) {
        for (int shift = 0; shift <= 16; shift += 8) {
            if (Math.abs(((actual >> shift) & 0xFF) - ((wanted >> shift) & 0xFF)) > 48) return false;
        }
        return true;
    }
}
