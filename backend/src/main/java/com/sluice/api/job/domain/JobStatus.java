package com.sluice.api.job.domain;

public enum JobStatus {
    QUEUED,
    RUNNING,
    RETRY_WAIT,
    REVIEW_REQUIRED,
    COMPLETED,
    FAILED;

    /** Terminal statuses end a run's event stream: no further transitions are reported. */
    public boolean isTerminal() {
        return this == COMPLETED || this == FAILED || this == REVIEW_REQUIRED;
    }
}
