package com.sluice.api.pipeline;

/**
 * A processor release a run needs is switched off, either platform-wide or for the run's project. Permanent for the
 * run: the worker fails it with {@code processor_disabled} instead of retrying. Stays an
 * {@link IllegalStateException} so earlier callers that caught that type are unaffected.
 */
public class ProcessorDisabledException extends IllegalStateException {
    public ProcessorDisabledException(String message) { super(message); }
}
