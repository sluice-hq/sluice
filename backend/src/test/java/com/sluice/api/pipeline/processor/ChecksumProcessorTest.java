package com.sluice.api.pipeline.processor;

import com.sluice.api.job.domain.Job;
import com.sluice.api.job.domain.JobStatus;
import com.sluice.api.pipeline.MediaResource;
import com.sluice.api.pipeline.ProcessingContext;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Random;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ChecksumProcessorTest {
    @Test
    void checksumMatchesSha256ForInputsAroundTheBufferSize() throws Exception {
        for (int length : new int[] {0, 1, 8192, 65_535, 65_536, 65_537, 300_000}) {
            byte[] bytes = new byte[length];
            new Random(length).nextBytes(bytes);
            String expected = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            MediaResource resource = new MediaResource() {
                public InputStream getInputStream() { return new ByteArrayInputStream(bytes); }
                public long getSize() { return bytes.length; }
                public void cleanup() {}
            };
            Instant now = Instant.now();
            Job job = new Job(UUID.randomUUID(), UUID.randomUUID(), JobStatus.QUEUED, now, now, UUID.randomUUID());
            var result = new ChecksumProcessor().process(new ProcessingContext(job, null, resource), null);
            assertEquals(expected, result.getMetadata().get("checksum"), "length " + length);
        }
    }
}
