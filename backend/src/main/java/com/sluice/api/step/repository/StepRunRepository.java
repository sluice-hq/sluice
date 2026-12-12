package com.sluice.api.step.repository;

import com.sluice.api.step.domain.StepRun;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface StepRunRepository extends JpaRepository<StepRun, UUID> {
    List<StepRun> findByJobIdOrderByStepIndexAsc(UUID jobId);
    List<StepRun> findByJobIdInOrderByStepIndexAsc(java.util.Collection<UUID> jobIds);
    java.util.Optional<StepRun> findByJobIdAndStepId(UUID jobId, String stepId);
}
