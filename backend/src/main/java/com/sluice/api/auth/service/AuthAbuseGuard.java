package com.sluice.api.auth.service;

import com.sluice.api.runtime.ConditionalOnApiRuntime;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

@Component
@ConditionalOnApiRuntime
public class AuthAbuseGuard {
    private final ConcurrentHashMap<String, Window> windows = new ConcurrentHashMap<>();
    private final AtomicLong checks = new AtomicLong();
    private final AuthAuditService audit;
    private final Clock clock;
    private final int maxEntries;
    private final long windowMillis;
    private final int signupLimit;
    private final int loginLimit;
    private final int verificationLimit;
    private final int recoveryLimit;
    private final int resetLimit;

    @Autowired
    public AuthAbuseGuard(AuthAuditService audit,
                          @Value("${sluice.auth.abuse.window-seconds:900}") long windowSeconds,
                          @Value("${sluice.auth.abuse.max-entries:10000}") int maxEntries,
                          @Value("${sluice.auth.abuse.signup-limit:5}") int signupLimit,
                          @Value("${sluice.auth.abuse.login-limit:10}") int loginLimit,
                          @Value("${sluice.auth.abuse.verification-limit:8}") int verificationLimit,
                          @Value("${sluice.auth.abuse.recovery-limit:5}") int recoveryLimit,
                          @Value("${sluice.auth.abuse.reset-limit:8}") int resetLimit) {
        this(audit, Clock.systemUTC(), windowSeconds, maxEntries, signupLimit, loginLimit,
                verificationLimit, recoveryLimit, resetLimit);
    }

    AuthAbuseGuard(AuthAuditService audit, Clock clock, long windowSeconds, int maxEntries,
                   int signupLimit, int loginLimit, int verificationLimit, int recoveryLimit,
                   int resetLimit) {
        this.audit = audit;
        this.clock = clock;
        this.windowMillis = Math.max(1, windowSeconds) * 1000;
        this.maxEntries = Math.max(100, maxEntries);
        this.signupLimit = signupLimit;
        this.loginLimit = loginLimit;
        this.verificationLimit = verificationLimit;
        this.recoveryLimit = recoveryLimit;
        this.resetLimit = resetLimit;
    }

    public void check(Operation operation, String client, String subject) {
        long now = clock.millis();
        if ((checks.incrementAndGet() & 63) == 0 || windows.size() >= maxEntries) cleanup(now);
        enforce(operation, "client", client, subject, now);
        enforce(operation, "subject", subject, subject, now);
    }

    private void enforce(Operation operation, String dimension, String value, String auditSubject, long now) {
        String key = operation.name() + ':' + dimension + ':' + digest(normalize(value));
        // A full table must never lock out new legitimate clients: whoever can mint client keys could
        // otherwise fill it and deny service. Make room by dropping the oldest windows instead.
        if (windows.size() >= maxEntries && !windows.containsKey(key)) evictOldest();
        Window window = windows.compute(key, (ignored, current) -> {
            if (current == null || current.startedAt + windowMillis <= now) return new Window(now, 1);
            return new Window(current.startedAt, current.count + 1);
        });
        if (window.count > limit(operation)) {
            audit.record(operation.auditType, "rate_limited", auditSubject, value);
            throw new AuthRateLimitException((window.startedAt + windowMillis - now + 999) / 1000);
        }
    }

    private int limit(Operation operation) {
        return switch (operation) {
            case SIGNUP -> signupLimit;
            case LOGIN -> loginLimit;
            case VERIFICATION_REQUEST, VERIFICATION_CONFIRM -> verificationLimit;
            case RECOVERY -> recoveryLimit;
            case RESET -> resetLimit;
        };
    }

    private void cleanup(long now) {
        windows.entrySet().removeIf(entry -> entry.getValue().startedAt + windowMillis <= now);
    }

    /**
     * Frees room for a new key when the table is still full after expired windows were cleaned up. Windows
     * with the oldest start are the closest to expiring anyway, so a flood of minted client keys displaces
     * older entries instead of locking out new callers. Runs only on the full path: one O(n) scan that drops
     * roughly 1% of the table, so a sustained flood does not rescan on every call.
     */
    private void evictOldest() {
        int size = windows.size();
        if (size < maxEntries) return;
        int toEvict = size - maxEntries + Math.max(1, maxEntries / 100);
        PriorityQueue<Map.Entry<String, Long>> oldest =
                new PriorityQueue<>(toEvict + 1, Map.Entry.<String, Long>comparingByValue().reversed());
        for (Map.Entry<String, Window> entry : windows.entrySet()) {
            oldest.add(Map.entry(entry.getKey(), entry.getValue().startedAt));
            if (oldest.size() > toEvict) oldest.poll();
        }
        for (Map.Entry<String, Long> victim : oldest) {
            // Remove only if the window is unchanged since the scan, so a window that was just renewed survives.
            windows.computeIfPresent(victim.getKey(),
                    (ignored, current) -> current.startedAt == victim.getValue() ? null : current);
        }
    }

    private String normalize(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }

    private String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception exception) {
            throw new IllegalStateException("Required SHA-256 digest is unavailable", exception);
        }
    }

    private record Window(long startedAt, int count) {}

    public enum Operation {
        SIGNUP("signup"), LOGIN("login"), VERIFICATION_REQUEST("verification_request"),
        VERIFICATION_CONFIRM("verification_confirm"), RECOVERY("recovery"), RESET("password_reset");

        private final String auditType;
        Operation(String auditType) { this.auditType = auditType; }
    }
}
