package com.sluice.api.exception;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.sluice.api.webhook.crypto.CryptoUnavailableException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.MissingRequestHeaderException;
import com.sluice.api.pipeline.validation.ConfigurationValidationError;
import com.sluice.api.pipeline.validation.ProcessorConfigurationException;
import com.sluice.api.auth.service.AuthRateLimitException;
import com.sluice.api.auth.service.InvalidAuthTokenException;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GlobalExceptionHandlerTest {
    private final Logger handlerLogger = (Logger) LoggerFactory.getLogger(GlobalExceptionHandler.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    @BeforeEach
    void captureLogs() {
        logs.start();
        handlerLogger.addAppender(logs);
    }

    @AfterEach
    void releaseLogs() {
        handlerLogger.detachAppender(logs);
    }

    @Test
    void mapsCryptoUnavailabilityToADependencyFailureAndLogsOnlyTheClass() {
        ProblemDetail response = new GlobalExceptionHandler().handleCryptoUnavailable(
                new CryptoUnavailableException("wrapped key https://vault.example/keys/kek token=raw-secret"));

        assertEquals(503, response.getStatus());
        assertEquals("dependency_unavailable", response.getProperties().get("code"));
        assertFalse(response.getDetail().contains("raw-secret"));
        assertFalse(response.getDetail().contains("vault.example"));
        assertEquals(1, logs.list.size());
        ILoggingEvent event = logs.list.get(0);
        assertEquals(Level.ERROR, event.getLevel());
        assertTrue(event.getFormattedMessage().contains(CryptoUnavailableException.class.getName()));
        assertFalse(event.getFormattedMessage().contains("raw-secret"));
        assertFalse(event.getFormattedMessage().contains("vault.example"));
        assertNull(event.getThrowableProxy());
    }

    @Test
    void illegalStateStillMapsToConflictButIsNowLoggedAtWarn() {
        ProblemDetail response = new GlobalExceptionHandler()
                .handleIllegalState(new IllegalStateException("Draft revision is stale"));

        assertEquals(409, response.getStatus());
        assertEquals("invalid_state", response.getProperties().get("code"));
        assertFalse(response.getDetail().contains("Draft revision"));
        assertEquals(1, logs.list.size());
        ILoggingEvent event = logs.list.get(0);
        assertEquals(Level.WARN, event.getLevel());
        assertTrue(event.getFormattedMessage().contains("java.lang.IllegalStateException"));
        assertTrue(event.getFormattedMessage().contains("Draft revision is stale"));
    }

    @Test
    void doesNotExposeIllegalArgumentDetails() {
        ProblemDetail response = new GlobalExceptionHandler()
                .handleIllegalArgument(new IllegalArgumentException("internal storage URL"));

        assertEquals(400, response.getStatus());
        assertEquals("The request is invalid.", response.getDetail());
        assertEquals("invalid_request", response.getProperties().get("code"));
        assertFalse(response.getDetail().contains("storage URL"));
    }

    @Test
    void mapsDatabaseConflictsWithoutExposingConstraintDetails() {
        ProblemDetail response = new GlobalExceptionHandler()
                .handleDataIntegrityViolation(new DataIntegrityViolationException("users_email_key"));

        assertEquals(409, response.getStatus());
        assertEquals("resource_conflict", response.getProperties().get("code"));
        assertFalse(response.getDetail().contains("users_email_key"));
    }

    @Test
    void exposesStructuredProcessorConfigurationErrors() {
        ProblemDetail response = new GlobalExceptionHandler().handleProcessorConfiguration(
                new ProcessorConfigurationException("resize@1.0.0", List.of(
                        new ConfigurationValidationError("/steps/0/config/width", "type",
                                "Configuration value has the wrong type."))));

        assertEquals(400, response.getStatus());
        assertEquals("processor_configuration_invalid", response.getProperties().get("code"));
        assertEquals("resize@1.0.0", response.getProperties().get("processor"));
        assertEquals(1, ((List<?>) response.getProperties().get("errors")).size());
    }

    @Test
    void mapsMissingRequiredHeadersToAClientError() {
        ProblemDetail response = new GlobalExceptionHandler()
                .handleMissingRequestHeader(org.mockito.Mockito.mock(MissingRequestHeaderException.class));

        assertEquals(400, response.getStatus());
        assertEquals("required_header_missing", response.getProperties().get("code"));
    }

    @Test
    void mapsInvalidAuthTokensWithoutExposingTokenDetails() {
        ProblemDetail response = new GlobalExceptionHandler()
                .handleInvalidAuthToken(new InvalidAuthTokenException());

        assertEquals(400, response.getStatus());
        assertEquals("invalid_or_expired_token", response.getProperties().get("code"));
    }

    @Test
    void rateLimitResponseIncludesRetryAfter() {
        var response = new GlobalExceptionHandler().handleAuthRateLimit(new AuthRateLimitException(42));

        assertEquals(429, response.getStatusCode().value());
        assertEquals("42", response.getHeaders().getFirst("Retry-After"));
        assertEquals("auth_rate_limited", response.getBody().getProperties().get("code"));
    }
}
