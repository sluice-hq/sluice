package com.sluice.api.pipeline.repository;

import com.sluice.api.pipeline.domain.PipelineVersion;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.List;
import java.util.UUID;

@Repository
public interface PipelineVersionRepository extends JpaRepository<PipelineVersion, UUID> {

    @Query("SELECT COALESCE(MAX(v.versionNumber), 0) FROM PipelineVersion v WHERE v.pipeline.id = :pipelineId")
    int getMaxVersionNumber(@Param("pipelineId") UUID pipelineId);

    @Query("SELECT v FROM PipelineVersion v JOIN FETCH v.pipeline WHERE v.id IN :ids")
    List<PipelineVersion> findAllWithPipelineByIdIn(@Param("ids") java.util.Collection<UUID> ids);

    Optional<PipelineVersion> findFirstByPipelineIdAndStatusOrderByVersionNumberDesc(UUID pipelineId, String status);
    Optional<PipelineVersion> findFirstByPipelineIdAndStatus(UUID pipelineId, String status);
    /** At most one DRAFT exists per pipeline (pipeline_versions_one_draft). */
    List<PipelineVersion> findByPipelineIdInAndStatus(java.util.Collection<UUID> pipelineIds, String status);
    Optional<PipelineVersion> findByPipelineIdAndVersionNumber(UUID pipelineId, int versionNumber);
    List<PipelineVersion> findByPipelineIdOrderByVersionNumberDesc(UUID pipelineId);

}
