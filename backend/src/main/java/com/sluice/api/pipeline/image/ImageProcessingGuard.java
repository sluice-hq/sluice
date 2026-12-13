package com.sluice.api.pipeline.image;

import com.sluice.api.pipeline.FileMediaResource;
import com.sluice.api.pipeline.MediaResource;
import com.sluice.api.pipeline.ProcessingContext;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.imageio.IIOException;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.event.IIOReadWarningListener;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageInputStreamImpl;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.util.Iterator;

@Component
public class ImageProcessingGuard {
    /** Approximate pixel budget of the subsampled verification decode in {@link #inspect(InputStream)}. */
    private static final double PROBE_TARGET_PIXELS = 1_000_000d;

    private final long maxInputBytes;
    private final long maxOutputBytes;
    private final long maxPixels;
    private final int maxDimension;
    private final long timeoutMillis;

    public ImageProcessingGuard(
            @Value("${sluice.processor.image.max-input-bytes:50000000}") long maxInputBytes,
            @Value("${sluice.processor.image.max-output-bytes:50000000}") long maxOutputBytes,
            @Value("${sluice.processor.image.max-pixels:40000000}") long maxPixels,
            @Value("${sluice.processor.image.max-dimension:10000}") int maxDimension,
            @Value("${sluice.processor.image.timeout-millis:30000}") long timeoutMillis) {
        if (maxInputBytes < 1 || maxOutputBytes < 1 || maxPixels < 1 || maxDimension < 1 || timeoutMillis < 1) {
            throw new IllegalArgumentException("Image processing limits must be positive");
        }
        this.maxInputBytes = maxInputBytes;
        this.maxOutputBytes = maxOutputBytes;
        this.maxPixels = maxPixels;
        this.maxDimension = maxDimension;
        this.timeoutMillis = timeoutMillis;
    }

    public DecodedImage decode(ProcessingContext context) throws Exception {
        MediaResource resource = context.getCurrentResource();
        long inputBytes = resource.getSize();
        if (inputBytes < 1 || inputBytes > maxInputBytes) {
            throw new IllegalArgumentException("Image input exceeds the configured byte limit");
        }
        long started = System.nanoTime();
        InputStream input = null;
        ImageInputStream imageInput = null;
        try {
            if (resource instanceof FileMediaResource fileResource) {
                // A File-backed stream reads in place; the InputStream overload would spool a temp copy.
                imageInput = new UnknownLengthFileImageInputStream(fileResource.getFile());
            } else {
                input = resource.getInputStream();
                imageInput = ImageIO.createImageInputStream(input);
            }
            if (imageInput == null) throw new InvalidMediaException("Image input cannot be inspected");
            Iterator<ImageReader> readers = ImageIO.getImageReaders(imageInput);
            if (!readers.hasNext()) throw new InvalidMediaException("Image input is not a supported image");
            ImageReader reader = readers.next();
            TruncationWatcher truncation = new TruncationWatcher();
            reader.addIIOReadWarningListener(truncation);
            BufferedImage image;
            try {
                reader.setInput(imageInput, false, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                validateDimensions(width, height);
                int frameCount = reader.getNumImages(true);
                if (frameCount > 1) throw new InvalidMediaException("Animated images are not supported");
                int orientation = ImageOrientation.read(reader, imageInput);
                image = reader.read(0);
                if (image == null) throw new InvalidMediaException("Image input cannot be decoded");
                // The JDK JPEG reader returns a half-grey image with only a warning when the data stops early.
                if (truncation.truncated) throw new InvalidMediaException("Image input cannot be decoded");
                if (orientation != ImageOrientation.NORMAL) {
                    image = ImageOrientation.apply(image, orientation);
                }
            } catch (ImageLimitExceededException | InvalidMediaException exception) {
                throw exception;
            } catch (IOException | RuntimeException exception) {
                // Codec-level failures (including a premature end of file, which is an EOFException rather than an
                // IIOException) mean the bytes are corrupt: a permanent failure, not a retryable storage error.
                throw new InvalidMediaException("Image input cannot be decoded");
            } finally {
                reader.dispose();
            }
            checkTime(started);
            return new DecodedImage(image, image.getWidth(), image.getHeight(), inputBytes, contentType(context));
        } finally {
            try {
                if (imageInput != null) imageInput.close();
            } finally {
                if (input != null) input.close();
            }
        }
    }

    /**
     * Validates an image without a full-size decode. Header dimensions are checked against the configured limits
     * first, then the whole stream is parsed through a subsampled read so corrupt data is detected while memory
     * stays bounded regardless of the declared size.
     */
    public ImageProbe inspect(InputStream input) {
        try (ImageInputStream imageInput = ImageIO.createImageInputStream(input)) {
            return inspectStream(imageInput);
        } catch (IOException exception) {
            throw new InvalidMediaException("Image input cannot be inspected");
        }
    }

    /** Same as {@link #inspect(InputStream)} but reads the file in place instead of spooling a temp copy. */
    public ImageProbe inspectFile(java.io.File file) {
        try (ImageInputStream imageInput = new UnknownLengthFileImageInputStream(file)) {
            return inspectStream(imageInput);
        } catch (IOException exception) {
            throw new InvalidMediaException("Image input cannot be inspected");
        }
    }

    private ImageProbe inspectStream(ImageInputStream imageInput) throws IOException {
        if (imageInput == null) throw new InvalidMediaException("Image input cannot be inspected");
        Iterator<ImageReader> readers = ImageIO.getImageReaders(imageInput);
        if (!readers.hasNext()) throw new InvalidMediaException("Image input is not a supported image");
        ImageReader reader = readers.next();
        try {
            int width;
            int height;
            try {
                reader.setInput(imageInput, false, true);
                width = reader.getWidth(0);
                height = reader.getHeight(0);
            } catch (IOException | RuntimeException exception) {
                throw new InvalidMediaException("Image input cannot be inspected");
            }
            validateDimensions(width, height);
            boolean displaysSideways = ImageOrientation.swapsDimensions(ImageOrientation.read(reader, imageInput));
            int step = (int) Math.max(1, Math.ceil(Math.sqrt((double) width * height / PROBE_TARGET_PIXELS)));
            ImageReadParam param = reader.getDefaultReadParam();
            param.setSourceSubsampling(step, step, 0, 0);
            BufferedImage image;
            try {
                image = reader.read(0, param);
            } catch (IOException | RuntimeException exception) {
                throw new InvalidMediaException("Image input cannot be decoded");
            }
            if (image == null) throw new InvalidMediaException("Image input cannot be decoded");
            // Report the dimensions the image displays at, so they match what the processors produce.
            if (displaysSideways) {
                return new ImageProbe(height, width, reader.getFormatName());
            }
            return new ImageProbe(width, height, reader.getFormatName());
        } finally {
            reader.dispose();
        }
    }

    public void validateOutput(java.io.File file, long startedNanos) {
        if (file.length() < 1 || file.length() > maxOutputBytes) {
            throw new IllegalArgumentException("Image output exceeds the configured byte limit");
        }
        checkTime(startedNanos);
    }

    public long startTimer() { return System.nanoTime(); }

    private void validateDimensions(int width, int height) {
        if (width < 1 || height < 1 || width > maxDimension || height > maxDimension
                || (long) width * height > maxPixels) {
            throw new ImageLimitExceededException("Image dimensions exceed the configured safety limits");
        }
    }

    private void checkTime(long startedNanos) {
        long elapsedMillis = java.time.Duration.ofNanos(System.nanoTime() - startedNanos).toMillis();
        if (elapsedMillis > timeoutMillis) {
            throw new IllegalArgumentException("Image processing exceeded the configured time limit");
        }
    }

    private String contentType(ProcessingContext context) {
        if (context.getCurrentResource() instanceof FileMediaResource file && file.getContentType() != null) {
            return file.getContentType();
        }
        return context.getAsset() == null ? null : context.getAsset().getContentType();
    }

    /**
     * Reads a file in place, like the stream {@code ImageIO.createImageInputStream(File)} returns, but reports an
     * unknown length ({@code -1}) exactly like the stream-backed ImageIO input used before. Readers such as the WebP
     * one consult {@code length()}, so a real length would change which files they accept (e.g. trailing bytes).
     */
    private static final class UnknownLengthFileImageInputStream extends ImageInputStreamImpl {
        private final RandomAccessFile file;

        UnknownLengthFileImageInputStream(java.io.File source) throws IOException {
            this.file = new RandomAccessFile(source, "r");
        }

        @Override
        public int read() throws IOException {
            checkClosed();
            bitOffset = 0;
            int value = file.read();
            if (value != -1) streamPos++;
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            checkClosed();
            bitOffset = 0;
            int read = file.read(buffer, offset, length);
            if (read != -1) streamPos += read;
            return read;
        }

        @Override
        public void seek(long position) throws IOException {
            checkClosed();
            super.seek(position);
            file.seek(position);
        }

        @Override
        public void close() throws IOException {
            super.close();
            file.close();
        }
    }

    /** Flags a premature end of data, which the JDK JPEG reader reports as a warning instead of failing. */
    private static final class TruncationWatcher implements IIOReadWarningListener {
        private boolean truncated;

        @Override
        public void warningOccurred(ImageReader source, String warning) {
            if (warning != null && warning.toLowerCase(java.util.Locale.ROOT).contains("premature end")) {
                truncated = true;
            }
        }
    }

    public record DecodedImage(BufferedImage image, int width, int height, long bytes, String mimeType) {}

    public record ImageProbe(int width, int height, String formatName) {}

    /** Declared image dimensions exceed the configured limits; still an {@link IllegalArgumentException}. */
    public static class ImageLimitExceededException extends IllegalArgumentException {
        public ImageLimitExceededException(String message) { super(message); }
    }
}
