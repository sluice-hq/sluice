package com.sluice.api.storage;

import com.azure.storage.blob.BlobClient;
import com.azure.storage.blob.BlobContainerClient;
import com.azure.storage.blob.BlobServiceClient;
import com.azure.storage.blob.models.BlobErrorCode;
import com.azure.storage.blob.models.BlobProperties;
import com.azure.storage.blob.models.BlobStorageException;
import com.sluice.api.observability.SluiceMetrics;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AzureBlobStorageServiceTest {
    @Test
    void replacesOnlyTheInternalStorageAccountBase() {
        String publicUrl = AzureBlobStorageService.replaceAccountBase(
                "http://azurite:10000/devstoreaccount1/",
                "http://localhost:10000/devstoreaccount1/",
                "http://azurite:10000/devstoreaccount1/assets/folder%2Fimage.png");

        assertThat(publicUrl)
                .isEqualTo("http://localhost:10000/devstoreaccount1/assets/folder%2Fimage.png");
    }

    @Test
    void rejectsUrlsFromAnotherStorageEndpoint() {
        assertThatThrownBy(() -> AzureBlobStorageService.replaceAccountBase(
                "http://azurite:10000/devstoreaccount1",
                "http://localhost:10000/devstoreaccount1",
                "http://untrusted.example/assets/image.png"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("storage account endpoint");
    }

    private static BlobStorageException status(int code, BlobErrorCode errorCode) {
        BlobStorageException exception = mock(BlobStorageException.class);
        when(exception.getStatusCode()).thenReturn(code);
        when(exception.getErrorCode()).thenReturn(errorCode);
        return exception;
    }

    private static AzureBlobStorageService service(BlobClient blob) {
        BlobServiceClient account = mock(BlobServiceClient.class);
        BlobContainerClient container = mock(BlobContainerClient.class);
        when(account.getBlobContainerClient("assets")).thenReturn(container);
        when(container.exists()).thenReturn(true);
        when(container.getBlobClient("a.png")).thenReturn(blob);
        AzureBlobStorageService service = new AzureBlobStorageService(account, "assets", 1, 24, false, "", "",
                new SluiceMetrics(new SimpleMeterRegistry()));
        service.init();
        return service;
    }

    @Test
    void sizeLookupIsOnePropertiesCallAndMapsNotFoundToMinusOne() {
        BlobClient blob = mock(BlobClient.class);
        BlobProperties properties = mock(BlobProperties.class);
        when(properties.getBlobSize()).thenReturn(42L);
        when(blob.getProperties()).thenReturn(properties);
        assertThat(service(blob).getFileSize("https://x/assets/a.png")).isEqualTo(42L);
        verify(blob, never()).exists();

        BlobClient missing = mock(BlobClient.class);
        BlobStorageException notFound = status(404, BlobErrorCode.BLOB_NOT_FOUND);
        when(missing.getProperties()).thenThrow(notFound);
        assertThat(service(missing).getFileSize("https://x/assets/a.png")).isEqualTo(-1L);
    }

    @Test
    void sizeLookupStillSurfacesOtherStorageFailures() {
        BlobClient blob = mock(BlobClient.class);
        BlobStorageException forbidden = status(403, BlobErrorCode.AUTHORIZATION_FAILURE);
        when(blob.getProperties()).thenThrow(forbidden);
        assertThatThrownBy(() -> service(blob).getFileSize("https://x/assets/a.png")).isSameAs(forbidden);
    }

    @Test
    void headerReadOfAnEmptyBlobYieldsNoBytesAndOtherFailuresKeepTheDownloadMessage() {
        BlobClient blob = mock(BlobClient.class);
        BlobStorageException invalidRange = status(416, BlobErrorCode.INVALID_RANGE);
        when(blob.downloadStreamWithResponse(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyBoolean(),
                any(), any())).thenThrow(invalidRange);
        assertThat(service(blob).readHeader("https://x/assets/a.png", 4096)).isEmpty();

        BlobClient broken = mock(BlobClient.class);
        BlobStorageException gone = status(404, BlobErrorCode.BLOB_NOT_FOUND);
        when(broken.downloadStreamWithResponse(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyBoolean(),
                any(), any())).thenThrow(gone);
        assertThatThrownBy(() -> service(broken).readHeader("https://x/assets/a.png", 4096))
                .isInstanceOf(RuntimeException.class).hasMessage("Failed to download blob for processing");
    }
}
