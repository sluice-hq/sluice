package com.sluice.api.security;

import com.sluice.api.runtime.ConditionalOnApiRuntime;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Enumeration;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Resolves the network address that per-client abuse limits are keyed by.
 *
 * <p>{@code X-Forwarded-For} is client-controlled except for the entries appended by infrastructure we
 * operate, so it is never read blindly. In order of precedence:
 * <ol>
 *   <li><b>Trusted backend-for-frontend claim.</b> When {@code sluice.http.proxy-token} is configured and
 *   the request presents the same value in {@code X-Sluice-Proxy-Token}, a valid IP literal in
 *   {@code X-Sluice-Client-IP} is used. The dashboard calls the API through the API's public ingress, so
 *   without this claim every dashboard user would share the dashboard's egress address.</li>
 *   <li><b>Trusted proxy hops.</b> With {@code sluice.http.trusted-proxy-hops} = N &gt;= 1, the entry N
 *   positions from the right of {@code X-Forwarded-For} is used. Each trusted hop appends the address of its
 *   peer, so the rightmost N entries were written by our own infrastructure and everything further left is
 *   untrusted client input. With 0, the header is ignored.</li>
 *   <li>The socket peer address.</li>
 * </ol>
 * Addresses are validated syntactically only. Nothing here resolves names, and the proxy token is never
 * logged or included in an exception message.
 */
@Component
@ConditionalOnApiRuntime
public class ClientAddressResolver {
    public static final String PROXY_TOKEN_HEADER = "X-Sluice-Proxy-Token";
    public static final String CLIENT_IP_HEADER = "X-Sluice-Client-IP";
    static final String FORWARDED_FOR_HEADER = "X-Forwarded-For";
    static final int MAX_TRUSTED_PROXY_HOPS = 5;
    static final int MAX_ADDRESS_LENGTH = 64;

    private static final Logger log = LoggerFactory.getLogger(ClientAddressResolver.class);
    private static final int MIN_RECOMMENDED_TOKEN_LENGTH = 32;
    private static final int MAX_CANDIDATE_LENGTH = 100;
    private static final Pattern ZONE_ID = Pattern.compile("[A-Za-z0-9_.~-]{1,32}");
    private static final String UNKNOWN = "unknown";

    private final byte[] proxyToken;
    private final int trustedProxyHops;

    public ClientAddressResolver(@Value("${sluice.http.proxy-token:}") String proxyToken,
                                 @Value("${sluice.http.trusted-proxy-hops:0}") int trustedProxyHops) {
        String configured = proxyToken == null ? "" : proxyToken.strip();
        this.proxyToken = configured.isEmpty() ? null : configured.getBytes(StandardCharsets.UTF_8);
        this.trustedProxyHops = Math.max(0, Math.min(MAX_TRUSTED_PROXY_HOPS, trustedProxyHops));
        if (this.proxyToken != null && configured.length() < MIN_RECOMMENDED_TOKEN_LENGTH) {
            log.warn("sluice.http.proxy-token is shorter than {} characters; use a long random value",
                    MIN_RECOMMENDED_TOKEN_LENGTH);
        }
    }

    public String resolve(HttpServletRequest request) {
        String claimed = trustedBffClaim(request);
        if (claimed != null) return claimed;
        String forwarded = forwardedClient(request);
        if (forwarded != null) return forwarded;
        return normalisePeer(request.getRemoteAddr());
    }

    private String trustedBffClaim(HttpServletRequest request) {
        if (proxyToken == null) return null;
        String presented = request.getHeader(PROXY_TOKEN_HEADER);
        if (presented == null) return null;
        if (!MessageDigest.isEqual(presented.getBytes(StandardCharsets.UTF_8), proxyToken)) return null;
        return parseAddress(request.getHeader(CLIENT_IP_HEADER));
    }

    private String forwardedClient(HttpServletRequest request) {
        if (trustedProxyHops == 0) return null;
        Enumeration<String> lines = request.getHeaders(FORWARDED_FOR_HEADER);
        if (lines == null || !lines.hasMoreElements()) return null;
        // Repeated header lines are one comma-joined list (RFC 9110); proxies append to the end of it.
        StringBuilder joined = new StringBuilder();
        while (lines.hasMoreElements()) {
            if (joined.length() > 0) joined.append(',');
            joined.append(lines.nextElement());
        }
        String[] entries = joined.toString().split(",", -1);
        if (entries.length < trustedProxyHops) return null;
        return parseAddress(entries[entries.length - trustedProxyHops]);
    }

    private static String normalisePeer(String remoteAddr) {
        if (remoteAddr == null || remoteAddr.isBlank()) return UNKNOWN;
        String value = remoteAddr.trim();
        if (value.length() > 2 && value.startsWith("[") && value.endsWith("]")) {
            value = value.substring(1, value.length() - 1);
        }
        int zone = value.indexOf('%');
        if (zone > 0 && value.indexOf(':') >= 0) value = value.substring(0, zone);
        return cap(value.toLowerCase(Locale.ROOT));
    }

    /**
     * Returns the normalised IP literal in {@code raw}, or null if it is not one. Accepts an optional port
     * ({@code 1.2.3.4:80}, {@code [::1]:443}), IPv6 brackets and an IPv6 zone id, and strips all three.
     */
    static String parseAddress(String raw) {
        if (raw == null) return null;
        String host = raw.trim();
        if (host.isEmpty() || host.length() > MAX_CANDIDATE_LENGTH) return null;

        if (host.charAt(0) == '[') {
            int close = host.indexOf(']');
            if (close < 0) return null;
            String rest = host.substring(close + 1);
            if (!rest.isEmpty() && !isPortSuffix(rest)) return null;
            host = host.substring(1, close);
            if (host.indexOf(':') < 0) return null;
        } else if (host.indexOf(':') >= 0 && host.indexOf(':') == host.lastIndexOf(':')) {
            if (!isPortSuffix(host.substring(host.indexOf(':')))) return null;
            host = host.substring(0, host.indexOf(':'));
        }

        int zone = host.indexOf('%');
        if (zone >= 0) {
            if (host.indexOf(':') < 0 || !ZONE_ID.matcher(host.substring(zone + 1)).matches()) return null;
            host = host.substring(0, zone);
        }

        if (!isIpv4(host) && !isIpv6(host)) return null;
        return cap(host.toLowerCase(Locale.ROOT));
    }

    private static boolean isPortSuffix(String suffix) {
        if (suffix.length() < 2 || suffix.length() > 6 || suffix.charAt(0) != ':') return false;
        int port = 0;
        for (int i = 1; i < suffix.length(); i++) {
            char c = suffix.charAt(i);
            if (c < '0' || c > '9') return false;
            port = port * 10 + (c - '0');
        }
        return port <= 65535;
    }

    private static boolean isIpv4(String value) {
        String[] octets = value.split("\\.", -1);
        if (octets.length != 4) return false;
        for (String octet : octets) {
            if (octet.isEmpty() || octet.length() > 3) return false;
            if (octet.length() > 1 && octet.charAt(0) == '0') return false;
            int number = 0;
            for (int i = 0; i < octet.length(); i++) {
                char c = octet.charAt(i);
                if (c < '0' || c > '9') return false;
                number = number * 10 + (c - '0');
            }
            if (number > 255) return false;
        }
        return true;
    }

    private static boolean isIpv6(String value) {
        if (value.length() < 2 || value.length() > 45 || value.indexOf(':') < 0) return false;
        int compression = value.indexOf("::");
        if (compression != value.lastIndexOf("::")) return false;
        if (compression < 0) return groupCount(value, true) == 8;
        int head = groupCount(value.substring(0, compression), false);
        int tail = groupCount(value.substring(compression + 2), true);
        return head >= 0 && tail >= 0 && head + tail <= 7;
    }

    /** Counts 16-bit groups in a colon-separated run, or returns -1 if any group is malformed. */
    private static int groupCount(String part, boolean allowTrailingIpv4) {
        if (part.isEmpty()) return 0;
        String[] tokens = part.split(":", -1);
        int count = 0;
        for (int i = 0; i < tokens.length; i++) {
            String token = tokens[i];
            if (allowTrailingIpv4 && i == tokens.length - 1 && token.indexOf('.') >= 0) {
                if (!isIpv4(token)) return -1;
                count += 2;
            } else {
                if (token.isEmpty() || token.length() > 4 || !isHex(token)) return -1;
                count += 1;
            }
        }
        return count;
    }

    private static boolean isHex(String value) {
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            boolean hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
            if (!hex) return false;
        }
        return true;
    }

    private static String cap(String value) {
        return value.length() > MAX_ADDRESS_LENGTH ? value.substring(0, MAX_ADDRESS_LENGTH) : value;
    }
}
