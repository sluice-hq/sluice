package com.sluice.api.governance;

import java.util.List;
import java.util.Map;

public interface ContentSafetyProvider {
    /**
     * Rejects an input of {@code sizeBytes} that {@link #analyze} would refuse for size alone, so callers can fail
     * before reading the content into memory. Must throw exactly what {@code analyze} throws for that size.
     */
    default void checkInputSize(long sizeBytes) {}

    ContentSafetyResult analyze(byte[] content, String mimeType) throws Exception;

    record ContentSafetyResult(String provider, String modelVersion, String requestId,
                               Map<String, Integer> categoryScores, List<String> reasonCodes) {}
}
