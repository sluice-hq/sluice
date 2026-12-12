package com.sluice.api.storage;

import org.springframework.web.multipart.MultipartFile;
import java.io.IOException;

public interface StorageService {
    /**
     * Uploads a file to the underlying storage mechanism.
     * @param file The file to upload.
     * @return The URL or path to the stored file.
     * @throws IOException If the upload fails.
     */
    String uploadFile(MultipartFile file) throws IOException;

    /**
     * Uploads a file from an input stream to the underlying storage mechanism.
     * @param filename The original filename.
     * @param contentType The MIME type.
     * @param inputStream The input stream.
     * @param size The size of the file.
     * @return The URL or path to the stored file.
     * @throws IOException If the upload fails.
     */
    String uploadFile(String filename, String contentType, java.io.InputStream inputStream, long size) throws IOException;

    /**
     * Writes a file to a caller-controlled, stable object name, replacing the prior bytes when present.
     * This is reserved for idempotent durable outputs whose object identity is owned by the application.
     */
    String uploadFileAt(String objectName, String contentType, java.io.InputStream inputStream, long size)
            throws IOException;

    /**
     * Deletes a file from the underlying storage mechanism.
     * @param fileUrl The URL or path of the file to delete.
     */
    void deleteFile(String fileUrl);

    /**
     * Downloads a file from the underlying storage mechanism.
     * @param fileUrl The URL or path of the file to download.
     * @return The file contents as a MediaResource.
     */
    com.sluice.api.pipeline.MediaResource downloadFile(String fileUrl);

    /**
     * Reads at most the first {@code maxBytes} bytes of a file (fewer if it is shorter). The default downloads the
     * whole file; implementations should override it with a ranged read.
     * @param fileUrl The URL or path of the file.
     * @param maxBytes The maximum number of leading bytes to return.
     * @return The leading bytes, or null if the file could not be opened.
     */
    default byte[] readHeader(String fileUrl, int maxBytes) throws Exception {
        com.sluice.api.pipeline.MediaResource resource = downloadFile(fileUrl);
        if (resource == null) return null;
        try (java.io.InputStream input = resource.getInputStream()) {
            return input.readNBytes(maxBytes);
        } finally {
            resource.cleanup();
        }
    }

    /**
     * Generates a direct upload URL (SAS) for a file.
     * @param blobName The name of the blob to create.
     * @param contentType The expected content type.
     * @return The upload URL.
     */
    String generateUploadUrl(String blobName, String contentType);

    /**
     * Generates a direct download URL (SAS) for a file.
     * @param fileUrl The URL of the blob.
     * @return The download URL.
     */
    String generateDownloadUrl(String fileUrl);

    /**
     * Checks if a file exists.
     * @param fileUrl The URL of the file.
     * @return true if the file exists.
     */
    boolean fileExists(String fileUrl);

    /**
     * Gets the size of a file.
     * @param fileUrl The URL of the file.
     * @return The size in bytes.
     */
    long getFileSize(String fileUrl);
}
