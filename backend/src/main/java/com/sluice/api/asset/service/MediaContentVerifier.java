package com.sluice.api.asset.service;

import com.sluice.api.config.MediaSafetyException;
import com.sluice.api.pipeline.FileMediaResource;
import com.sluice.api.pipeline.MediaResource;
import com.sluice.api.pipeline.image.ImageProcessingGuard;
import com.sluice.api.storage.StorageService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/** Verifies uploaded bytes against the declared globally-supported media type. */
@Component
public class MediaContentVerifier {
    private static final int HEADER_LIMIT = 4096;
    private static final Set<String> IMAGE_TYPES = Set.of("image/jpeg", "image/png", "image/gif");
    private static final int MIN_CONCURRENT_IMAGES = 1;
    private static final int MAX_CONCURRENT_IMAGES = 16;
    private final StorageService storage;
    private final ImageProcessingGuard imageGuard;
    /** Bounds simultaneous image decodes so concurrent upload completions cannot exhaust the API heap. */
    private final Semaphore imagePermits;
    private final long acquireTimeoutMillis;

    public MediaContentVerifier(
            StorageService storage,
            ImageProcessingGuard imageGuard,
            @Value("${sluice.media.verify.max-concurrent-images:2}") int maxConcurrentImages,
            @Value("${sluice.media.verify.acquire-timeout-ms:10000}") long acquireTimeoutMillis) {
        this.storage = storage;
        this.imageGuard = imageGuard;
        this.imagePermits = new Semaphore(
                Math.max(MIN_CONCURRENT_IMAGES, Math.min(MAX_CONCURRENT_IMAGES, maxConcurrentImages)), true);
        this.acquireTimeoutMillis = Math.max(0, acquireTimeoutMillis);
    }

    public void verify(String storageUrl, String declaredContentType) {
        if (declaredContentType == null || declaredContentType.isBlank()) {
            throw unsupported("Uploaded media type cannot be verified");
        }
        String contentType = declaredContentType.toLowerCase(java.util.Locale.ROOT);
        if (!IMAGE_TYPES.contains(contentType) && !"application/pdf".equals(contentType)
                && !"video/mp4".equals(contentType)) {
            throw unsupported("Uploaded media type has no content verifier");
        }
        if (!IMAGE_TYPES.contains(contentType)) {
            // PDF and MP4 are decided by the first few KB, so a ranged read replaces downloading the whole blob.
            // Storage failures (unchecked) propagate as they did from downloadFile, so they stay retryable; only a
            // failure to read the bytes themselves means the upload cannot be inspected.
            byte[] header;
            try {
                header = storage.readHeader(storageUrl, HEADER_LIMIT);
            } catch (RuntimeException exception) {
                throw exception;
            } catch (Exception exception) {
                throw unsupported("Uploaded media could not be inspected");
            }
            if (header == null) throw unsupported("Uploaded media could not be inspected");
            boolean valid = "application/pdf".equals(contentType) ? isPdf(header) : isMp4(header);
            if (!valid) throw unsupported("Uploaded bytes do not match the declared media type");
            return;
        }
        MediaResource resource = storage.downloadFile(storageUrl);
        if (resource == null) {
            throw unsupported("Uploaded media could not be inspected");
        }
        try {
            if (resource instanceof FileMediaResource fileResource) {
                inspectImage(null, fileResource.getFile());
            } else {
                try (InputStream input = resource.getInputStream()) {
                    inspectImage(input, null);
                }
            }
        } catch (MediaSafetyException exception) {
            throw exception;
        } catch (Exception exception) {
            throw unsupported("Uploaded media could not be inspected");
        } finally {
            resource.cleanup();
        }
    }

    private void inspectImage(InputStream input, java.io.File file) {
        acquireImagePermit();
        try {
            if (file != null) imageGuard.inspectFile(file); else imageGuard.inspect(input);
        } catch (ImageProcessingGuard.ImageLimitExceededException exception) {
            throw unsupported("Uploaded image dimensions exceed the configured safety limits");
        } catch (IllegalArgumentException exception) {
            throw unsupported("Uploaded image could not be decoded");
        } finally {
            imagePermits.release();
        }
    }

    private void acquireImagePermit() {
        boolean acquired;
        try {
            acquired = imagePermits.tryAcquire(acquireTimeoutMillis, TimeUnit.MILLISECONDS);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw busy();
        }
        if (!acquired) throw busy();
    }

    private MediaSafetyException busy() {
        return new MediaSafetyException(HttpStatus.SERVICE_UNAVAILABLE, "media_verification_busy",
                "Media verification is busy; retry the completion request");
    }

    private boolean isPdf(byte[] header) {
        byte[] magic = "%PDF-".getBytes(StandardCharsets.US_ASCII);
        int searchLimit = Math.min(1024, header.length - magic.length + 1);
        for (int offset = 0; offset < searchLimit; offset++) {
            boolean match = true;
            for (int index = 0; index < magic.length; index++) match &= header[offset + index] == magic[index];
            if (match) return true;
        }
        return false;
    }

    private boolean isMp4(byte[] header) {
        if (header.length < 16 || header[4] != 'f' || header[5] != 't' || header[6] != 'y' || header[7] != 'p') {
            return false;
        }
        long boxSize = ((long) Byte.toUnsignedInt(header[0]) << 24)
                | ((long) Byte.toUnsignedInt(header[1]) << 16)
                | ((long) Byte.toUnsignedInt(header[2]) << 8)
                | Byte.toUnsignedInt(header[3]);
        if (boxSize < 16 || boxSize % 4 != 0) return false;
        for (int index = 8; index < 12; index++) {
            int value = Byte.toUnsignedInt(header[index]);
            if (value < 0x20 || value > 0x7e) return false;
        }
        return true;
    }

    private MediaSafetyException unsupported(String message) {
        return new MediaSafetyException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "media_unreadable", message);
    }
}
