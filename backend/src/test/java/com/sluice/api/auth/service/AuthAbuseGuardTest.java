package com.sluice.api.auth.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class AuthAbuseGuardTest {
    private static final AuthAbuseGuard.Operation LOGIN = AuthAbuseGuard.Operation.LOGIN;

    @Test
    void boundsAttemptsByBothClientAndSubject() {
        AuthAuditService audit = mock(AuthAuditService.class);
        AuthAbuseGuard guard = new AuthAbuseGuard(audit,
                Clock.fixed(Instant.parse("2026-08-31T00:00:00Z"), ZoneOffset.UTC),
                60, 100, 2, 2, 2, 2, 2);

        assertDoesNotThrow(() -> guard.check(AuthAbuseGuard.Operation.LOGIN, "client-a", "dev@example.com"));
        assertDoesNotThrow(() -> guard.check(AuthAbuseGuard.Operation.LOGIN, "client-b", "dev@example.com"));
        assertThrows(AuthRateLimitException.class,
                () -> guard.check(AuthAbuseGuard.Operation.LOGIN, "client-c", "dev@example.com"));
        verify(audit).record("login", "rate_limited", "dev@example.com", "dev@example.com");
    }

    @Test
    void fullTableAdmitsAndCountsNewClients() {
        AuthAuditService audit = mock(AuthAuditService.class);
        SteppingClock clock = new SteppingClock();
        AuthAbuseGuard guard = new AuthAbuseGuard(audit, clock, 3600, 100, 2, 2, 2, 2, 2);
        fillTable(guard, clock, 50);

        // The table holds 100 windows. The next distinct client used to be rejected outright.
        assertDoesNotThrow(() -> guard.check(LOGIN, "new-client", "new@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "new-client", "new@example.com"));
        // The new key is genuinely counted, not merely tolerated.
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "new-client", "new@example.com"));
        verify(audit).record("login", "rate_limited", "new@example.com", "new-client");
    }

    @Test
    void floodOfMintedClientKeysStaysBoundedAndNeverLocksOutALegitimateClient() {
        SteppingClock clock = new SteppingClock();
        AuthAbuseGuard guard = new AuthAbuseGuard(mock(AuthAuditService.class), clock, 3600, 100, 2, 2, 2, 2, 2);

        for (int i = 0; i < 1000; i++) {
            int attacker = i;
            clock.step();
            assertDoesNotThrow(() -> guard.check(LOGIN, "minted-" + attacker, "victim-" + attacker + "@example.com"));
        }
        assertTrue(trackedWindows(guard) <= 100, "the table must stay within its configured bound");

        clock.step();
        assertDoesNotThrow(() -> guard.check(LOGIN, "legit-client", "legit@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "legit-client", "legit@example.com"));
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "legit-client", "legit@example.com"));
    }

    @Test
    void existingRecentKeysKeepCountingWhenTheTableOverflows() {
        SteppingClock clock = new SteppingClock();
        AuthAbuseGuard guard = new AuthAbuseGuard(mock(AuthAuditService.class), clock, 3600, 100, 2, 2, 2, 2, 2);
        fillTable(guard, clock, 49);
        clock.step();
        assertDoesNotThrow(() -> guard.check(LOGIN, "hot-client", "hot@example.com"));

        clock.step();
        assertDoesNotThrow(() -> guard.check(LOGIN, "overflow-client", "overflow@example.com"));

        // The hot client's window is newer than the evicted ones, so its count carries on rather than resetting.
        assertDoesNotThrow(() -> guard.check(LOGIN, "hot-client", "hot@example.com"));
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "hot-client", "hot@example.com"));
    }

    @Test
    void overflowEvictsTheOldestWindowsFirst() {
        SteppingClock clock = new SteppingClock();
        AuthAbuseGuard guard = new AuthAbuseGuard(mock(AuthAuditService.class), clock, 3600, 100, 2, 2, 2, 2, 2);
        assertDoesNotThrow(() -> guard.check(LOGIN, "oldest-client", "oldest@example.com"));
        fillTable(guard, clock, 49);
        clock.step();
        assertDoesNotThrow(() -> guard.check(LOGIN, "overflow-client", "overflow@example.com"));

        // oldest-client's window started first, so making room dropped it and it starts a fresh count.
        assertDoesNotThrow(() -> guard.check(LOGIN, "oldest-client", "oldest@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "oldest-client", "oldest@example.com"));
    }

    @Test
    void overflowNeverResetsARateLimitedWindow() {
        SteppingClock clock = new SteppingClock();
        AuthAbuseGuard guard = new AuthAbuseGuard(mock(AuthAuditService.class), clock, 3600, 100, 2, 2, 2, 2, 2);
        // One client blocked by its own count, and one account blocked by attempts from several clients.
        assertDoesNotThrow(() -> guard.check(LOGIN, "blocked-client", "s1@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "blocked-client", "s2@example.com"));
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "blocked-client", "s3@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "c1", "victim@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "c2", "victim@example.com"));
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "c3", "victim@example.com"));
        // A flood of fresh keys overflows the table several times over.
        fillTable(guard, clock, 300);

        // The blocked client and the targeted account are still blocked: only unblocked windows were evicted.
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "blocked-client", "other@example.com"));
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "fresh-client", "victim@example.com"));
    }

    @Test
    void ipv6ClientsShareOneLimitPerSlash64() {
        AuthAbuseGuard guard = new AuthAbuseGuard(mock(AuthAuditService.class), new SteppingClock(),
                3600, 100, 2, 2, 2, 2, 2);
        assertDoesNotThrow(() -> guard.check(LOGIN, "2001:db8:1:2::1", "a@example.com"));
        assertDoesNotThrow(() -> guard.check(LOGIN, "2001:db8:1:2:ffff::9", "b@example.com"));
        assertThrows(AuthRateLimitException.class, () -> guard.check(LOGIN, "2001:db8:1:2::abcd", "c@example.com"));
        // A different /64 has its own window.
        assertDoesNotThrow(() -> guard.check(LOGIN, "2001:db8:1:3::1", "d@example.com"));
    }

    @Test
    void clientBucketKeepsIpv4AndNonAddressesUnchanged() {
        assertEquals("203.0.113.7", AuthAbuseGuard.clientBucket("203.0.113.7"));
        assertEquals("test-client-1", AuthAbuseGuard.clientBucket("test-client-1"));
        assertEquals("unknown", AuthAbuseGuard.clientBucket("unknown"));
        assertEquals("20010db800010002::/64", AuthAbuseGuard.clientBucket("2001:db8:1:2::5"));
        // IPv4-mapped IPv6 is the IPv4 client itself.
        assertEquals("::ffff:203.0.113.7", AuthAbuseGuard.clientBucket("::ffff:203.0.113.7"));
    }

    private static int trackedWindows(AuthAbuseGuard guard) {
        return ((Map<?, ?>) ReflectionTestUtils.getField(guard, "windows")).size();
    }

    /** Adds distinct client and subject windows, two per check, so {@code checks * 2} entries are live. */
    private static void fillTable(AuthAbuseGuard guard, SteppingClock clock, int checks) {
        for (int i = 0; i < checks; i++) {
            int index = i;
            clock.step();
            assertDoesNotThrow(() -> guard.check(LOGIN, "filler-" + index, "filler-" + index + "@example.com"));
        }
    }

    /** A clock whose reading only moves when told to, giving every window a distinct, ordered start. */
    private static final class SteppingClock extends Clock {
        private Instant now = Instant.parse("2026-08-31T00:00:00Z");

        void step() {
            now = now.plusMillis(1);
        }

        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
