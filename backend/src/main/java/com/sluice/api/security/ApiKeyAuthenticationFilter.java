package com.sluice.api.security;

import com.sluice.api.auth.domain.ProjectContext;
import com.sluice.api.auth.repository.ApiKeyRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;
import java.util.Optional;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

public class ApiKeyAuthenticationFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(ApiKeyAuthenticationFilter.class);
    private static final String API_KEY_HEADER = "X-API-Key";
    private final ApiKeyRepository apiKeyRepository;
    private final boolean requireVerifiedEmail;

    public ApiKeyAuthenticationFilter(ApiKeyRepository apiKeyRepository) {
        this(apiKeyRepository, false);
    }

    public ApiKeyAuthenticationFilter(ApiKeyRepository apiKeyRepository, boolean requireVerifiedEmail) {
        this.apiKeyRepository = apiKeyRepository;
        this.requireVerifiedEmail = requireVerifiedEmail;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        
        String apiKey = request.getHeader(API_KEY_HEADER);

        if (apiKey != null && apiKey.startsWith("sl_live_")) {
            String keyHash = ApiKeyHasher.sha256(apiKey);
            Optional<ApiKeyRepository.AuthenticationSnapshot> validKey =
                    apiKeyRepository.findActiveForAuthentication(keyHash);

            if (validKey.isPresent()) {
                ApiKeyRepository.AuthenticationSnapshot key = validKey.get();
                if (requireVerifiedEmail && key.getOwnerUnverified()) {
                    // Keys minted before verification was enforced could belong to a squatter's project. Same problem
                    // shape as an unverified session, and the request stops here so it never authenticates.
                    log.info("api_key_refused reason=owner_email_unverified keyId={} projectId={}",
                            key.getId(), key.getProjectId());
                    SecurityProblems.write(response, HttpStatus.FORBIDDEN,
                            "Verify the project owner's email address to use this API key.",
                            "email_verification_required");
                    return;
                }
                ProjectContext context = new ProjectContext(key.getProjectId(), null, true);
                
                UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                        context, null, Collections.emptyList()
                );
                SecurityContextHolder.getContext().setAuthentication(auth);
                Instant now = Instant.now();
                Instant cutoff = now.minus(15, ChronoUnit.MINUTES);
                // Same staleness rule as the update's WHERE clause; skipping avoids a transaction per request.
                if (key.getLastUsedAt() == null || key.getLastUsedAt().isBefore(cutoff)) {
                    apiKeyRepository.updateLastUsedAtIfStale(key.getId(), now, cutoff);
                }
            }
        }

        filterChain.doFilter(request, response);
    }

}
