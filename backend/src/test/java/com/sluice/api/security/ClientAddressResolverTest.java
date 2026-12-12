package com.sluice.api.security;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class ClientAddressResolverTest {
    private static final String TOKEN = "unit-test-proxy-token-0123456789-abcdefghij";
    private static final String PEER = "10.0.0.9";

    @Test
    void hopsZeroIgnoresSpoofedForwardedFor() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 0);

        assertEquals(PEER, resolver.resolve(request("6.6.6.6, 7.7.7.7")));
    }

    @Test
    void hopsOneTakesTheRightmostEntry() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);

        assertEquals("203.0.113.50", resolver.resolve(request("203.0.113.50")));
        assertEquals("203.0.113.50", resolver.resolve(request("198.51.100.1, 203.0.113.50")));
    }

    @Test
    void spoofedLeftmostEntryIsIgnoredWithOneHop() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);

        assertEquals("203.0.113.50", resolver.resolve(request("6.6.6.6, 7.7.7.7, 203.0.113.50")));
    }

    @Test
    void hopsTwoTakesTheSecondEntryFromTheRight() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 2);

        assertEquals("198.51.100.7", resolver.resolve(request("6.6.6.6, 198.51.100.7, 203.0.113.50")));
    }

    @Test
    void repeatedForwardedForLinesAreOneList() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);
        MockHttpServletRequest request = request(null);
        request.addHeader("X-Forwarded-For", "6.6.6.6");
        request.addHeader("X-Forwarded-For", "203.0.113.50");

        assertEquals("203.0.113.50", resolver.resolve(request));
    }

    @Test
    void hopsBeyondEntryCountFallsBackToPeer() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 3);

        assertEquals(PEER, resolver.resolve(request("6.6.6.6, 203.0.113.50")));
    }

    @Test
    void missingForwardedForFallsBackToPeer() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);

        assertEquals(PEER, resolver.resolve(request(null)));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "not-an-ip", "evil.example.com", "999.1.1.1", "1.2.3", "1.2.3.4.5", "01.2.3.4", "1.2.3.4/32",
            "::g", "1:2:3:4:5:6:7:8:9", "1::2::3", ":1:2:3:4:5:6:7", "1.2.3.4::", "<script>", "unknown"})
    void invalidRightmostEntryFallsBackToPeer(String junk) {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);

        assertEquals(PEER, resolver.resolve(request("203.0.113.50, " + junk)));
    }

    @Test
    void emptyRightmostEntryFallsBackToPeerInsteadOfSkippingToSpoofableEntries() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);

        assertEquals(PEER, resolver.resolve(request("6.6.6.6, ")));
    }

    @Test
    void hopsAreClampedToTheSupportedRange() {
        assertEquals(PEER, new ClientAddressResolver("", -4).resolve(request("6.6.6.6")));
        // 9 clamps to 5, so a six-entry list yields its second entry, not a nonexistent ninth.
        assertEquals("1.1.1.2", new ClientAddressResolver("", 9)
                .resolve(request("1.1.1.1, 1.1.1.2, 1.1.1.3, 1.1.1.4, 1.1.1.5, 1.1.1.6")));
        assertEquals(PEER, new ClientAddressResolver("", 9).resolve(request("1.1.1.1, 1.1.1.2, 1.1.1.3, 1.1.1.4")));
    }

    @Test
    void validTokenAndAddressHeaderAreUsed() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 1);

        assertEquals("198.51.100.23", resolver.resolve(bff("203.0.113.50", TOKEN, "198.51.100.23")));
        assertEquals("2001:db8::7", resolver.resolve(bff("203.0.113.50", TOKEN, "2001:DB8::7")));
    }

    @Test
    void validTokenIsHonouredEvenWithoutTrustedHops() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 0);

        assertEquals("198.51.100.23", resolver.resolve(bff(null, TOKEN, "198.51.100.23")));
    }

    @Test
    void wrongTokenIgnoresTheAddressHeader() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 1);

        assertEquals("203.0.113.50", resolver.resolve(bff("203.0.113.50", TOKEN + "x", "198.51.100.23")));
        assertEquals("203.0.113.50", resolver.resolve(bff("203.0.113.50", "x", "198.51.100.23")));
        assertEquals("203.0.113.50", resolver.resolve(bff("203.0.113.50", "", "198.51.100.23")));
    }

    @Test
    void missingTokenIgnoresTheAddressHeader() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 1);

        assertEquals("203.0.113.50", resolver.resolve(bff("203.0.113.50", null, "198.51.100.23")));
    }

    @Test
    void blankConfiguredTokenNeverTrustsTheHeaders() {
        for (String configured : new String[] {"", "   ", null}) {
            ClientAddressResolver resolver = new ClientAddressResolver(configured, 0);

            assertEquals(PEER, resolver.resolve(bff(null, "", "198.51.100.23")));
            assertEquals(PEER, resolver.resolve(bff(null, "   ", "198.51.100.23")));
            assertEquals(PEER, resolver.resolve(bff(null, null, "198.51.100.23")));
        }
    }

    @Test
    void configuredTokenWhitespaceIsTrimmed() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN + "\n", 0);

        assertEquals("198.51.100.23", resolver.resolve(bff(null, TOKEN, "198.51.100.23")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "not-an-ip", "evil.example.com", "6.6.6.6, 7.7.7.7", "999.1.1.1", "1.2.3.4%eth0",
            "[1.2.3.4]", "::1%", "::1%bad zone", "fe80::1%eth0%1", "localhost"})
    void invalidClientIpHeaderIsIgnored(String junk) {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 1);

        assertEquals("203.0.113.50", resolver.resolve(bff("203.0.113.50", TOKEN, junk)));
    }

    @Test
    void missingClientIpHeaderFallsThroughToTrustedHops() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 1);

        assertEquals("203.0.113.50", resolver.resolve(bff("203.0.113.50", TOKEN, null)));
    }

    @Test
    void ipv6BracketsPortAndZoneAreNormalised() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 1);

        assertEquals("2001:db8::1", resolver.resolve(request("6.6.6.6, [2001:DB8::1]")));
        assertEquals("2001:db8::1", resolver.resolve(request("[2001:db8::1]:443")));
        assertEquals("fe80::1", resolver.resolve(request("fe80::1%eth0")));
        assertEquals("fe80::1", resolver.resolve(request("[fe80::1%eth0]")));
        assertEquals("::ffff:192.0.2.1", resolver.resolve(request("::FFFF:192.0.2.1")));
        assertEquals("203.0.113.50", resolver.resolve(request("203.0.113.50:51234")));
    }

    @Test
    void ipv6BracketsAreStrippedFromTheTokenHeaderToo() {
        ClientAddressResolver resolver = new ClientAddressResolver(TOKEN, 0);

        assertEquals("2001:db8::1", resolver.resolve(bff(null, TOKEN, "[2001:DB8::1]")));
    }

    @Test
    void peerAddressIsNormalisedAndCapped() {
        ClientAddressResolver resolver = new ClientAddressResolver("", 0);
        MockHttpServletRequest zoned = request(null);
        zoned.setRemoteAddr("[FE80::1%eth0]");
        assertEquals("fe80::1", resolver.resolve(zoned));

        MockHttpServletRequest huge = request(null);
        huge.setRemoteAddr("A".repeat(500));
        assertEquals(ClientAddressResolver.MAX_ADDRESS_LENGTH, resolver.resolve(huge).length());

        MockHttpServletRequest blank = request(null);
        blank.setRemoteAddr(" ");
        assertEquals("unknown", resolver.resolve(blank));
    }

    @Test
    void parseAddressAcceptsOnlyIpLiterals() {
        assertEquals("0.0.0.0", ClientAddressResolver.parseAddress("0.0.0.0"));
        assertEquals("255.255.255.255", ClientAddressResolver.parseAddress(" 255.255.255.255 "));
        assertEquals("::", ClientAddressResolver.parseAddress("::"));
        assertEquals("::1", ClientAddressResolver.parseAddress("::1"));
        assertEquals("1:2:3:4:5:6:7:8", ClientAddressResolver.parseAddress("1:2:3:4:5:6:7:8"));
        assertEquals("1:2:3:4:5:6:1.2.3.4", ClientAddressResolver.parseAddress("1:2:3:4:5:6:1.2.3.4"));
        assertEquals("1:2:3:4:5:6:7::", ClientAddressResolver.parseAddress("1:2:3:4:5:6:7::"));
        assertNull(ClientAddressResolver.parseAddress(null));
        assertNull(ClientAddressResolver.parseAddress("1:2:3:4:5:6:7:8::"));
        assertNull(ClientAddressResolver.parseAddress("12345::1"));
        assertNull(ClientAddressResolver.parseAddress("1.2.3.4:99999"));
        assertNull(ClientAddressResolver.parseAddress("1.2.3.4:"));
        assertNull(ClientAddressResolver.parseAddress("[::1"));
        assertNull(ClientAddressResolver.parseAddress("a".repeat(101)));
    }

    private static MockHttpServletRequest request(String forwardedFor) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr(PEER);
        if (forwardedFor != null) request.addHeader("X-Forwarded-For", forwardedFor);
        return request;
    }

    private static MockHttpServletRequest bff(String forwardedFor, String token, String clientIp) {
        MockHttpServletRequest request = request(forwardedFor);
        if (token != null) request.addHeader(ClientAddressResolver.PROXY_TOKEN_HEADER, token);
        if (clientIp != null) request.addHeader(ClientAddressResolver.CLIENT_IP_HEADER, clientIp);
        return request;
    }
}
