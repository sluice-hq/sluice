package com.sluice.api.pipeline.image;

/**
 * The input bytes are not an image the pipeline can decode (unsupported, truncated or corrupt). Permanent: retrying
 * the same bytes cannot succeed. Stays an {@link IllegalArgumentException} so existing permanent-failure handling
 * and callers that catch it keep working; the worker reports it as {@code invalid_media}.
 */
public class InvalidMediaException extends IllegalArgumentException {
    public InvalidMediaException(String message) { super(message); }
}
