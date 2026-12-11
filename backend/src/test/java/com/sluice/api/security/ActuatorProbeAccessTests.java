package com.sluice.api.security;

import com.sluice.api.support.SluiceIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SluiceIntegrationTest
@TestPropertySource(properties = {
        "sluice.actuator.public-prometheus=false",
        // No RabbitMQ broker runs in tests; production disables this indicator for the same reason.
        "management.health.rabbit.enabled=false"
})
class ActuatorProbeAccessTests {
    @Autowired private WebApplicationContext context;
    private MockMvc mockMvc;

    @BeforeEach
    void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @Test
    void probeEndpointsArePublicWithoutCredentials() throws Exception {
        mockMvc.perform(get("/actuator/health/liveness")).andExpect(status().isOk());
        mockMvc.perform(get("/actuator/health/readiness")).andExpect(status().isOk());
        mockMvc.perform(get("/actuator/health")).andExpect(status().isOk());
    }

    @Test
    void otherHealthGroupsStayAuthenticated() throws Exception {
        mockMvc.perform(get("/actuator/health/db")).andExpect(status().isUnauthorized());
    }

    @Test
    void prometheusStaysAuthenticatedWhenNotPublic() throws Exception {
        mockMvc.perform(get("/actuator/prometheus")).andExpect(status().isUnauthorized());
    }
}
