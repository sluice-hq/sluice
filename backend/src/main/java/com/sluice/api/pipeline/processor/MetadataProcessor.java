package com.sluice.api.pipeline.processor;

import com.sluice.api.pipeline.ProcessingContext;
import com.sluice.api.pipeline.Processor;
import com.sluice.api.pipeline.image.ImageProcessingGuard;
import org.springframework.stereotype.Component;

import com.sluice.api.pipeline.ProcessorResult;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.sluice.api.pipeline.ProcessorMetadata;
import java.util.List;
import com.sluice.api.pipeline.ProcessorManifestResources;

@Component
public class MetadataProcessor implements Processor {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(MetadataProcessor.class);

    private final ImageProcessingGuard guard;

    public MetadataProcessor(ImageProcessingGuard guard) {
        this.guard = guard;
    }

    @Override
    public ProcessorMetadata getMetadata() {
        return new ProcessorMetadata(
            "metadata",
            List.of("image/*"),
            (inputMimeType, config) -> inputMimeType,
            ProcessorManifestResources.load("metadata-1.0.0.json")
        );
    }

    @Override
    public ProcessorResult process(ProcessingContext context, JsonNode config) throws Exception {
        Map<String, Object> metadata = new HashMap<>();
        long fileSize = context.getCurrentResource().getSize();
        metadata.put("fileSize", fileSize);
        
        try {
            ImageProcessingGuard.ImageProbe probe;
            if (context.getCurrentResource() instanceof com.sluice.api.pipeline.FileMediaResource fileResource) {
                probe = guard.inspectFile(fileResource.getFile());
            } else {
                try (InputStream is = context.getCurrentResource().getInputStream()) {
                    probe = guard.inspect(is);
                }
            }
            metadata.put("width", probe.width());
            metadata.put("height", probe.height());
            log.debug("metadata_extracted jobId={} sizeBytes={} width={} height={}",
                    context.getJob().getId(), fileSize, probe.width(), probe.height());
        } catch (IllegalArgumentException exception) {
            log.warn("metadata_parse_failed jobId={}", context.getJob().getId());
            throw exception;
        } catch (Exception e) {
            log.warn("metadata_parse_failed jobId={}", context.getJob().getId(), e);
            var invalid = new com.sluice.api.pipeline.image.InvalidMediaException("Image metadata could not be read");
            invalid.initCause(e);
            throw invalid;
        }

        return new ProcessorResult(null, metadata);
    }
}
