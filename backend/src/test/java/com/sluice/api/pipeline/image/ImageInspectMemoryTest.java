package com.sluice.api.pipeline.image;

import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.lang.management.ManagementFactory;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Measurement, not a threshold: prints the bytes the verification decode allocates for a progressive versus a
 * baseline JPEG near the configured limits. Allocation numbers are environment-dependent, so only success is asserted.
 */
// Manual measurement (allocates ~150 MB): run with SLUICE_MEASURE_IMAGE_MEMORY=true.
@EnabledIfEnvironmentVariable(named = "SLUICE_MEASURE_IMAGE_MEMORY", matches = "true")
class ImageInspectMemoryTest {
    private static final int SIDE = 6000;
    private final ImageProcessingGuard guard = new ImageProcessingGuard(50_000_000, 50_000_000, 40_000_000, 10_000, 30_000);

    @Test
    @Timeout(120)
    void measuresInspectAllocationForProgressiveAndBaselineJpegs() throws Exception {
        byte[] progressive = jpeg(true);
        byte[] baseline = jpeg(false);
        // Warm up the codec so one-off class loading does not pollute the numbers.
        allocatedBy(baseline);
        long baselineBytes = allocatedBy(baseline);
        long baselineNative = peakProcessCommitDelta(baseline);
        long progressiveBytes = allocatedBy(progressive);
        long progressiveNative = peakProcessCommitDelta(progressive);
        System.out.printf("inspect() Java-heap allocation for %dx%d JPEG: progressive=%d MB (file %d KB), baseline=%d MB (file %d KB)%n",
                SIDE, SIDE, progressiveBytes >> 20, progressive.length >> 10, baselineBytes >> 20, baseline.length >> 10);
        System.out.printf("inspect() peak process commit growth (includes native libjpeg memory): progressive=%d MB, baseline=%d MB%n",
                progressiveNative >> 20, baselineNative >> 20);
    }

    /** Samples process committed memory while inspect runs, to catch native (non-heap) buffers. */
    private long peakProcessCommitDelta(byte[] jpeg) throws Exception {
        com.sun.management.OperatingSystemMXBean os =
                (com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
        long start = os.getCommittedVirtualMemorySize();
        java.util.concurrent.atomic.AtomicLong peak = new java.util.concurrent.atomic.AtomicLong(start);
        java.util.concurrent.atomic.AtomicBoolean running = new java.util.concurrent.atomic.AtomicBoolean(true);
        Thread sampler = new Thread(() -> {
            while (running.get()) {
                peak.accumulateAndGet(os.getCommittedVirtualMemorySize(), Math::max);
                try { Thread.sleep(2); } catch (InterruptedException e) { return; }
            }
        });
        sampler.setDaemon(true);
        sampler.start();
        try {
            guard.inspect(new ByteArrayInputStream(jpeg));
        } finally {
            running.set(false);
            sampler.join();
        }
        return Math.max(0, peak.get() - start);
    }

    private long allocatedBy(byte[] jpeg) {
        com.sun.management.ThreadMXBean threads = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
        long threadId = Thread.currentThread().getId();
        long before = threads.getThreadAllocatedBytes(threadId);
        ImageProcessingGuard.ImageProbe probe = guard.inspect(new ByteArrayInputStream(jpeg));
        long after = threads.getThreadAllocatedBytes(threadId);
        assertNotNull(probe);
        assertEquals(SIDE, probe.width());
        assertEquals(SIDE, probe.height());
        return after - before;
    }

    private static byte[] jpeg(boolean progressive) throws Exception {
        BufferedImage image = new BufferedImage(SIDE, SIDE, BufferedImage.TYPE_INT_RGB);
        int[] row = new int[SIDE];
        for (int y = 0; y < SIDE; y++) {
            for (int x = 0; x < SIDE; x++) {
                row[x] = ((x * 255 / SIDE) << 16) | ((y * 255 / SIDE) << 8) | ((x + y) & 0xFF);
            }
            image.getRaster().setDataElements(0, y, SIDE, 1, row);
        }
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        try (ByteArrayOutputStream bytes = new ByteArrayOutputStream();
             ImageOutputStream output = ImageIO.createImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(0.7f);
            param.setProgressiveMode(progressive ? ImageWriteParam.MODE_DEFAULT : ImageWriteParam.MODE_DISABLED);
            writer.setOutput(output);
            writer.write(null, new IIOImage(image, null, null), param);
            output.flush();
            image = null;
            return bytes.toByteArray();
        } finally {
            writer.dispose();
        }
    }
}
