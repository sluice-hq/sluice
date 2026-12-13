package com.sluice.api.security;

import com.sluice.api.auth.domain.User;
import com.sluice.api.auth.repository.ApiKeyRepository;
import com.sluice.api.auth.repository.UserRepository;
import com.sluice.api.project.repository.ProjectMemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Exercises the real {@link SecurityConfig} filter chain with verification enforced. It uses a plain Spring web
 * context with mocked repositories and stub controllers, so it needs neither Docker nor a database.
 */
@SpringJUnitWebConfig(EmailVerificationEnforcementSecurityTest.TestConfig.class)
@TestPropertySource(properties = "sluice.auth.require-verified-email=true")
class EmailVerificationEnforcementSecurityTest {
    private static final String SECRET = "unit-test-jwt-secret-that-is-at-least-thirty-two-bytes-long";

    @Autowired private WebApplicationContext context;
    @Autowired private JwtService jwt;
    @Autowired private UserRepository users;
    @Autowired private ApiKeyRepository apiKeys;
    private MockMvc mockMvc;

    @BeforeEach
    void setup() {
        reset(users, apiKeys);
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @Test
    void unverifiedUserCanReadTheirSession() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me").header("Authorization", bearer(unverifiedUser())))
                .andExpect(status().isOk());
    }

    @Test
    void unverifiedUserCanStillRequestAVerificationEmail() throws Exception {
        mockMvc.perform(post("/api/v1/auth/verification/request")
                        .header("Authorization", bearer(unverifiedUser()))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isAccepted());
    }

    @Test
    void unverifiedUserIsRefusedElsewhereWithADistinctProblemCode() throws Exception {
        String token = bearer(unverifiedUser());
        UUID projectId = UUID.randomUUID();

        mockMvc.perform(post("/api/v1/projects/" + projectId + "/api-keys")
                        .header("Authorization", token).header("X-Project-ID", projectId.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"squat\"}"))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.status").value(403))
                .andExpect(jsonPath("$.code").value("email_verification_required"))
                .andExpect(jsonPath("$.detail").value("Verify your email address to use this feature."));
        mockMvc.perform(post("/api/v1/webhook-endpoints").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
        mockMvc.perform(get("/api/v1/assets").header("Authorization", token))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
        // Only the session read is open; other methods on the same path are not.
        mockMvc.perform(post("/api/v1/auth/me").header("Authorization", token))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
    }

    @Test
    void verifiedUserIsUnaffected() throws Exception {
        String token = bearer(verifiedUser());

        mockMvc.perform(get("/api/v1/auth/me").header("Authorization", token)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/assets").header("Authorization", token)).andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/webhook-endpoints").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isCreated());
    }

    @Test
    void apiKeyOfAProjectWithAVerifiedOwnerIsAccepted() throws Exception {
        String rawKey = "sl_live_" + UUID.randomUUID();
        givenKey(rawKey, false);

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey)).andExpect(status().isOk());
    }

    @Test
    void apiKeyOfAProjectWhoseOwnerNeverVerifiedIsRefusedWithTheVerificationProblem() throws Exception {
        String rawKey = "sl_live_" + UUID.randomUUID();
        givenKey(rawKey, true);

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.status").value(403))
                .andExpect(jsonPath("$.code").value("email_verification_required"))
                .andExpect(jsonPath("$.detail").exists());
        // The refusal covers every endpoint, including ones that would otherwise be open to any authenticated caller.
        mockMvc.perform(post("/api/v1/webhook-endpoints").header("X-API-Key", rawKey)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
    }

    @Test
    void anUnverifiedOwnersKeyDoesNotRescueARequestThatAlsoCarriesAVerifiedBearerToken() throws Exception {
        String rawKey = "sl_live_" + UUID.randomUUID();
        givenKey(rawKey, true);

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey)
                        .header("Authorization", bearer(verifiedUser())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
    }

    @Test
    void anApiKeyWinsOverAnUnverifiedBearerTokenOnTheSameRequest() throws Exception {
        String rawKey = "sl_live_" + UUID.randomUUID();
        givenKey(rawKey, false);

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey)
                        .header("Authorization", bearer(unverifiedUser())))
                .andExpect(status().isOk());
    }

    @Test
    void anUnknownOrRevokedKeyStaysUnauthenticated() throws Exception {
        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", "sl_live_" + UUID.randomUUID()))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("unauthenticated"));
    }

    private void givenKey(String rawKey, boolean ownerUnverified) {
        ApiKeyRepository.AuthenticationSnapshot snapshot = snapshot(ownerUnverified);
        when(apiKeys.findActiveForAuthentication(ApiKeyHasher.sha256(rawKey))).thenReturn(Optional.of(snapshot));
    }

    private static ApiKeyRepository.AuthenticationSnapshot snapshot(boolean ownerUnverified) {
        ApiKeyRepository.AuthenticationSnapshot snapshot = mock(ApiKeyRepository.AuthenticationSnapshot.class);
        when(snapshot.getId()).thenReturn(UUID.randomUUID());
        when(snapshot.getProjectId()).thenReturn(UUID.randomUUID());
        when(snapshot.getLastUsedAt()).thenReturn(Instant.now());
        when(snapshot.getOwnerUnverified()).thenReturn(ownerUnverified);
        return snapshot;
    }

    @Test
    void anonymousRequestsStillGetTheGenericUnauthenticatedProblem() throws Exception {
        mockMvc.perform(get("/api/v1/assets"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("unauthenticated"));
        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("unauthenticated"));
    }

    private String bearer(User user) {
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        UserRepository.AuthSnapshot snapshot = mock(UserRepository.AuthSnapshot.class);
        when(snapshot.getSessionVersion()).thenReturn(user.getSessionVersion());
        when(snapshot.getVerifiedAt()).thenReturn(user.getVerifiedAt());
        when(users.findAuthSnapshot(org.mockito.ArgumentMatchers.eq(user.getId()), org.mockito.ArgumentMatchers.any()))
                .thenReturn(Optional.of(snapshot));
        return "Bearer " + jwt.generateToken(user.getId(), user.getSessionVersion());
    }

    private User unverifiedUser() {
        return new User(UUID.randomUUID(), "squatter@example.com", "hash", Instant.now());
    }

    private User verifiedUser() {
        User user = unverifiedUser();
        user.verify(Instant.now());
        return user;
    }

    @Configuration
    @EnableWebMvc
    @Import(SecurityConfig.class)
    static class TestConfig {
        @Bean JwtService jwtService() { return new JwtService(SECRET, 60_000); }
        @Bean UserRepository userRepository() { return mock(UserRepository.class); }
        @Bean ApiKeyRepository apiKeyRepository() { return mock(ApiKeyRepository.class); }
        @Bean ProjectMemberRepository projectMemberRepository() { return mock(ProjectMemberRepository.class); }
        @Bean Probes probes() { return new Probes(); }
    }

    @RestController
    @RequestMapping("/api/v1")
    static class Probes {
        @GetMapping("/auth/me") String me() { return "me"; }
        @PostMapping("/auth/me") String meWrongMethod() { return "wrong"; }
        @PostMapping("/auth/verification/request")
        ResponseEntity<String> verificationRequest() { return ResponseEntity.status(HttpStatus.ACCEPTED).body("sent"); }
        @PostMapping("/projects/{id}/api-keys")
        ResponseEntity<String> createKey() { return ResponseEntity.status(HttpStatus.CREATED).body("key"); }
        @PostMapping("/webhook-endpoints")
        ResponseEntity<String> createWebhook() { return ResponseEntity.status(HttpStatus.CREATED).body("hook"); }
        @GetMapping("/assets") String assets() { return "assets"; }
    }
}
