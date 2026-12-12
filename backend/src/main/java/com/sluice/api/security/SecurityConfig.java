package com.sluice.api.security;

import com.sluice.api.auth.repository.ApiKeyRepository;
import com.sluice.api.project.repository.ProjectMemberRepository;
import com.sluice.api.auth.repository.UserRepository;
import com.sluice.api.runtime.ConditionalOnApiRuntime;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;

import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;

import java.util.List;
import java.util.function.Supplier;

@Configuration
@EnableWebSecurity
@ConditionalOnApiRuntime
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class SecurityConfig {

    private final JwtService jwtService;
    private final ProjectMemberRepository projectMemberRepository;
    private final ApiKeyRepository apiKeyRepository;
    private final UserRepository userRepository;
    private final List<String> allowedOrigins;
    private final boolean publicPrometheus;
    private final boolean requireVerifiedEmail;

    public SecurityConfig(JwtService jwtService, ProjectMemberRepository projectMemberRepository,
                          ApiKeyRepository apiKeyRepository,
                          UserRepository userRepository,
                          @Value("${sluice.cors.allowed-origins:http://localhost:3000}") String allowedOrigins,
                          @Value("${sluice.actuator.public-prometheus:false}") boolean publicPrometheus,
                          @Value("${sluice.auth.require-verified-email:false}") boolean requireVerifiedEmail) {
        this.jwtService = jwtService;
        this.projectMemberRepository = projectMemberRepository;
        this.apiKeyRepository = apiKeyRepository;
        this.userRepository = userRepository;
        this.allowedOrigins = List.of(allowedOrigins.split(",")).stream().map(String::trim)
                .filter(origin -> !origin.isEmpty()).toList();
        this.publicPrometheus = publicPrometheus;
        this.requireVerifiedEmail = requireVerifiedEmail;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        JwtAuthenticationFilter jwtAuthFilter = new JwtAuthenticationFilter(
                jwtService, projectMemberRepository, userRepository, requireVerifiedEmail);
        ApiKeyAuthenticationFilter apiKeyAuthFilter = new ApiKeyAuthenticationFilter(apiKeyRepository);
        
        http
            .csrf(AbstractHttpConfigurer::disable)
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .exceptionHandling(exceptions -> exceptions
                .authenticationEntryPoint((request, response, exception) ->
                    writeProblem(response, HttpStatus.UNAUTHORIZED, "Authentication is required.", "unauthenticated"))
                .accessDeniedHandler((request, response, exception) -> {
                    // An unverified session is denied everywhere except the allowlist below, so a denial for it
                    // is a verification problem the dashboard can act on rather than a generic permission error.
                    if (JwtAuthenticationFilter.isEmailUnverified(
                            SecurityContextHolder.getContext().getAuthentication())) {
                        writeProblem(response, HttpStatus.FORBIDDEN,
                                "Verify your email address to use this feature.", "email_verification_required");
                    } else {
                        writeProblem(response, HttpStatus.FORBIDDEN,
                                "You do not have permission for this operation.", "forbidden");
                    }
                }))
            // Add both filters. They will selectively authenticate based on the presence of headers.
            .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(apiKeyAuthFilter, JwtAuthenticationFilter.class)
            .authorizeHttpRequests(authorize -> {
                // An SSE stream's completion re-enters the filter chain as an ASYNC dispatch without the original
                // credentials; the request was already authorized, so re-checking it aborts the committed stream.
                authorize.dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll();
                authorize.requestMatchers("/api/v1/auth/login", "/api/v1/auth/signup",
                        "/api/v1/auth/verification/request", "/api/v1/auth/verification/confirm",
                        "/api/v1/auth/recovery", "/api/v1/auth/reset",
                        "/actuator/health", "/actuator/health/liveness",
                        "/actuator/health/readiness", "/actuator/info").permitAll();
                if (publicPrometheus) authorize.requestMatchers("/actuator/prometheus").permitAll();
                // The only authenticated endpoint an unverified user may reach: the dashboard reads it to learn
                // that verification is pending. Resending the email uses the public verification endpoint above.
                authorize.requestMatchers(HttpMethod.GET, "/api/v1/auth/me").authenticated();
                authorize.anyRequest().access(SecurityConfig::verifiedIdentity);
            });

        return http.build();
    }

    /** Authenticated, and not restricted to the verification allowlist. API-key requests carry no restriction. */
    static AuthorizationDecision verifiedIdentity(Supplier<? extends Authentication> authentication,
                                                  RequestAuthorizationContext context) {
        Authentication current = authentication.get();
        boolean granted = current != null && current.isAuthenticated()
                && !(current instanceof AnonymousAuthenticationToken)
                && !JwtAuthenticationFilter.isEmailUnverified(current);
        return new AuthorizationDecision(granted);
    }

    private void writeProblem(HttpServletResponse response, HttpStatus status, String detail, String code)
            throws java.io.IOException {
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.getWriter().write("{\"status\":" + status.value()
                + ",\"detail\":\"" + detail + "\",\"code\":\"" + code + "\"}");
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(allowedOrigins);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("authorization", "content-type", "x-api-key", "x-project-id"));
        configuration.setExposedHeaders(List.of("x-api-key"));
        configuration.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
