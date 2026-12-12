package com.sluice.api.auth.service;

import com.sluice.api.runtime.ConditionalOnApiRuntime;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

@Component
@ConditionalOnApiRuntime
public class AuthAbuseGuard {
    private static final Pattern IPV6_LITERAL = Pattern.compile("[0-9A-Fa-f:.]{2,45}");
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
        enforce(operation, "client", clientBucket(client), client, subject, now);
        enforce(operation, "subject", subject, subject, subject, now);
    }

    private void enforce(Operation operation, String dimension, String keyValue, String value, String auditSubject,
                         long now) {
        String key = operation.name() + ':' + dimension + ':' + digest(normalize(keyValue));
        // A full table must never lock out new legitimate clients: whoever can mint client keys could
        // otherwise fill it and deny service. Make room by dropping the oldest windows instead.
        if (windows.size() >= maxEntries && !windows.containsKey(key)) evictOldest();
        int limit = limit(operation);
        Window window = windows.compute(key, (ignored, current) -> {
            if (current == null || current.startedAt + windowMillis <= now) return new Window(now, 1, 1 > limit);
            int count = current.count + 1;
            return new Window(current.startedAt, count, count > limit);
        });
        if (window.limited) {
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
        // Keep the toEvict best victims: windows still under their limit before rate-limited ones, so a flood of
        // fresh keys cannot reset a client or account that is currently blocked; oldest first within each group.
        Comparator<Victim> preference = Comparator.comparing(Victim::limited).thenComparingLong(Victim::startedAt);
        PriorityQueue<Victim> victims = new PriorityQueue<>(toEvict + 1, preference.reversed());
        for (Map.Entry<String, Window> entry : windows.entrySet()) {
            Window window = entry.getValue();
            victims.add(new Victim(entry.getKey(), window.startedAt, window.limited));
            if (victims.size() > toEvict) victims.poll();
        }
        for (Victim victim : victims) {
            // Remove only if the window is unchanged since the scan, so a window that was just renewed survives.
            windows.computeIfPresent(victim.key(),
                    (ignored, current) -> current.startedAt == victim.startedAt() ? null : current);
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

    /**
     * Per-client limits group IPv6 addresses by /64, the smallest block an ISP or cloud usually assigns, so one
     * host cannot mint a fresh limit per address. IPv4 and non-IP peers are used as they are. Audit records keep
     * the full address.
     */
    static String clientBucket(String client) {
        if (client == null || client.indexOf(':') < 0 || !IPV6_LITERAL.matcher(client).matches()) return client;
        try {
            // The pattern admits only IPv6 literal characters, so this parses and never resolves a hostname.
            InetAddress address = InetAddress.getByName(client);
            if (!(address instanceof Inet6Address)) return client;
            byte[] bytes = address.getAddress();
            return HexFormat.of().formatHex(bytes, 0, 8) + "::/64";
        } catch (Exception exception) {
            return client;
        }
    }

    private record Window(long startedAt, int count, boolean limited) {}

    private record Victim(String key, long startedAt, boolean limited) {}

    public enum Operation {
        SIGNUP("signup"), LOGIN("login"), VERIFICATION_REQUEST("verification_request"),
        VERIFICATION_CONFIRM("verification_confirm"), RECOVERY("recovery"), RESET("password_reset");

        private final String auditType;
        Operation(String auditType) { this.auditType = auditType; }
    }
}
