package com.sluice.api.pipeline;

import com.fasterxml.jackson.databind.JsonNode;
import com.sluice.api.pipeline.catalog.domain.ProcessorVersion;
import com.sluice.api.pipeline.catalog.repository.ProcessorVersionRepository;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

@Component
public class PipelineResolver {
    
    private final ProcessorRegistry processorRegistry;
    private final ProcessorVersionRepository processorVersions;

    public PipelineResolver(ProcessorRegistry processorRegistry) {
        this(processorRegistry, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public PipelineResolver(ProcessorRegistry processorRegistry, ProcessorVersionRepository processorVersions) {
        this.processorRegistry = processorRegistry;
        this.processorVersions = processorVersions;
    }

    public Pipeline resolve(JsonNode definition) {
        List<ConfiguredStep> steps = new ArrayList<>();
        java.util.Map<String, ProcessorVersion> persistedVersions = persistedVersions(definition);
        
        if (definition != null && definition.has("steps") && definition.get("steps").isArray()) {
            for (JsonNode stepNode : definition.get("steps")) {
                String processorName = stepNode.get("processor").asText();
                String stepId = stepNode.get("id").asText();
                JsonNode config = stepNode.has("config") ? stepNode.get("config") : null;
                
                Processor processor = stepNode.hasNonNull("version")
                        ? processorRegistry.get(processorName, stepNode.get("version").asText())
                        : processorRegistry.get(processorName);
                boolean globallyDisabled = "DISABLED".equals(processor.getManifest().status());
                if (!globallyDisabled && processorVersions != null) {
                    ProcessorVersion persisted = persistedVersions.get(
                            versionKey(processorName, stepNode.path("version").asText()));
                    globallyDisabled = persisted != null && "DISABLED".equals(persisted.getLifecycleStatus());
                }
                if (globallyDisabled) {
                    throw new IllegalStateException("Processor release is globally disabled: "
                            + processor.getManifest().key());
                }
                steps.add(new ConfiguredStep(stepId, processor, config));
            }
        }
        
        return new Pipeline(steps);
    }

    /** Loads every referenced processor release in one query rather than one per step. */
    private java.util.Map<String, ProcessorVersion> persistedVersions(JsonNode definition) {
        java.util.Map<String, ProcessorVersion> byKey = new java.util.HashMap<>();
        if (processorVersions == null || definition == null || !definition.has("steps")
                || !definition.get("steps").isArray()) {
            return byKey;
        }
        java.util.Set<String> slugs = new java.util.HashSet<>();
        java.util.Set<String> semanticVersions = new java.util.HashSet<>();
        for (JsonNode stepNode : definition.get("steps")) {
            if (stepNode == null || !stepNode.hasNonNull("processor")) continue;
            slugs.add(stepNode.get("processor").asText());
            semanticVersions.add(stepNode.path("version").asText());
        }
        if (slugs.isEmpty()) return byKey;
        for (ProcessorVersion version : processorVersions.findByDefinitionSlugInAndSemanticVersionIn(
                slugs, semanticVersions)) {
            byKey.put(versionKey(version.getDefinition().getSlug(), version.getSemanticVersion()), version);
        }
        return byKey;
    }

    private static String versionKey(String slug, String semanticVersion) {
        return slug + '\u0000' + semanticVersion;
    }
}
