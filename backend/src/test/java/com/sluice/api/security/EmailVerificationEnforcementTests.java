package com.sluice.api.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sluice.api.auth.repository.ApiKeyRepository;
import com.sluice.api.auth.repository.AuthAuditEventRepository;
import com.sluice.api.auth.repository.AuthTokenRepository;
import com.sluice.api.auth.repository.UserRepository;
import com.sluice.api.project.repository.ProjectMemberRepository;
import com.sluice.api.project.repository.ProjectRepository;
import com.sluice.api.support.SluiceIntegrationTest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.UUID;

import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Full-stack check of verified-email enforcement. Needs the Testcontainers PostgreSQL instance (Docker). */
@SluiceIntegrationTest
@TestPropertySource(properties = {
        "sluice.auth.require-verified-email=true",
        "sluice.auth.email.outbox.initial-delay-millis=3600000"})
class EmailVerificationEnforcementTests {
    @Autowired private WebApplicationContext context;
    @Autowired private ApiKeyRepository apiKeyRepository;
    @Autowired private AuthAuditEventRepository auditRepository;
    @Autowired private AuthTokenRepository tokenRepository;
    @Autowired private ProjectMemberRepository memberRepository;
    @Autowired private ProjectRepository projectRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private JdbcTemplate jdbcTemplate;
    private MockMvc mockMvc;
    private final ObjectMapper mapper = new ObjectMapper();
    private final String clientAddress = "verify-test-client-" + UUID.randomUUID();

    @BeforeEach
    void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @AfterEach
    void cleanup() {
        apiKeyRepository.deleteAll();
        auditRepository.deleteAll();
        tokenRepository.deleteAll();
        memberRepository.deleteAll();
        projectRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    void unverifiedAccountCanReadItsSessionButCannotCreateKeysOrWebhooks() throws Exception {
        Account account = signup();

        mockMvc.perform(get("/api/v1/auth/me").header("Authorization", account.bearer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailVerified").value(false))
                .andExpect(jsonPath("$.emailVerificationRequired").value(true));
        mockMvc.perform(post("/api/v1/projects/" + account.projectId() + "/api-keys")
                        .header("Authorization", account.bearer()).header("X-Project-ID", account.projectId())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"squat\"}"))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.code").value("email_verification_required"));
        mockMvc.perform(post("/api/v1/webhook-endpoints")
                        .header("Authorization", account.bearer()).header("X-Project-ID", account.projectId())
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
        mockMvc.perform(get("/api/v1/projects").header("Authorization", account.bearer()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));
    }

    @Test
    void verifyingTheEmailLiftsTheRestrictionForTheExistingToken() throws Exception {
        Account account = signup();
        markVerified(account.email(), true);

        mockMvc.perform(get("/api/v1/auth/me").header("Authorization", account.bearer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailVerified").value(true))
                .andExpect(jsonPath("$.emailVerificationRequired").value(false));
        mockMvc.perform(get("/api/v1/projects").header("Authorization", account.bearer()))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/projects/" + account.projectId() + "/api-keys")
                        .header("Authorization", account.bearer()).header("X-Project-ID", account.projectId())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"integration\"}"))
                .andExpect(status().isCreated());
    }

    @Test
    void apiKeysFollowTheirProjectOwnersVerificationStateOnEveryRequest() throws Exception {
        Account account = signup();
        markVerified(account.email(), true);
        JsonNode createdKey = mapper.readTree(mockMvc.perform(post("/api/v1/projects/" + account.projectId() + "/api-keys")
                        .header("Authorization", account.bearer()).header("X-Project-ID", account.projectId())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"machine\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        String rawKey = createdKey.get("value").asText();

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey)).andExpect(status().isOk());

        // The owner loses verification (or, as in the squatter case, never had it): the key stops working at once.
        markVerified(account.email(), false);
        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.status").value(403))
                .andExpect(jsonPath("$.code").value("email_verification_required"));
        mockMvc.perform(get("/api/v1/assets")
                        .header("Authorization", account.bearer()).header("X-Project-ID", account.projectId()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));

        // Nothing is cached: verifying again restores the key on the next request.
        markVerified(account.email(), true);
        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey)).andExpect(status().isOk());
    }

    @Test
    void aKeyCreatedBeforeEnforcementByASquatterStaysRefusedUntilTheOwnerVerifies() throws Exception {
        Account squatter = signup();
        String rawKey = "sl_live_" + UUID.randomUUID();
        jdbcTemplate.update("insert into api_keys(id, project_id, key_hash, name, created_at) values (?, ?, ?, ?, now())",
                UUID.randomUUID(), UUID.fromString(squatter.projectId()), ApiKeyHasher.sha256(rawKey), "legacy");

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("email_verification_required"));

        markVerified(squatter.email(), true);
        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey)).andExpect(status().isOk());
    }

    @Test
    void aRevokedKeyIsRejectedAsUnauthenticatedEvenWhenTheOwnerIsVerified() throws Exception {
        Account account = signup();
        markVerified(account.email(), true);
        String rawKey = "sl_live_" + UUID.randomUUID();
        jdbcTemplate.update("insert into api_keys(id, project_id, key_hash, name, created_at, revoked_at) "
                        + "values (?, ?, ?, ?, now(), now())",
                UUID.randomUUID(), UUID.fromString(account.projectId()), ApiKeyHasher.sha256(rawKey), "revoked");

        mockMvc.perform(get("/api/v1/assets").header("X-API-Key", rawKey))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("unauthenticated"));
    }

    private Account signup() throws Exception {
        String email = "verify-" + UUID.randomUUID() + "@example.com";
        String body = "{\"email\":\"%s\",\"password\":\"correct-horse-battery\",\"projectName\":\"Demo\"}"
                .formatted(email);
        JsonNode signup = mapper.readTree(mockMvc.perform(post("/api/v1/auth/signup")
                        .with(remoteClient()).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        return new Account(email, "Bearer " + signup.get("token").asText(), signup.get("selectedProjectId").asText());
    }

    private void markVerified(String email, boolean verified) {
        jdbcTemplate.update(verified
                ? "update users set verified_at = now() where lower(email) = ?"
                : "update users set verified_at = null where lower(email) = ?", email.toLowerCase());
    }

    private RequestPostProcessor remoteClient() {
        return request -> {
            request.setRemoteAddr(clientAddress);
            return request;
        };
    }

    private record Account(String email, String bearer, String projectId) {}
}
