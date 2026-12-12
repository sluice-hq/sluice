package com.sluice.api.security;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.ResourcePropertySource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.assertj.core.api.Assertions.assertThat;

/** Guards the hosted edge settings in application-production.properties without needing a database. */
class ProductionEdgeConfigurationTest {
    private ApplicationContextRunner productionRunner() {
        return new ApplicationContextRunner()
                .withUserConfiguration(ClientAddressResolver.class)
                .withInitializer(context -> {
                    try {
                        context.getEnvironment().getPropertySources().addLast(new ResourcePropertySource(
                                new ClassPathResource("application-production.properties")));
                        // Base defaults sit below the profile, as Spring Boot orders them.
                        context.getEnvironment().getPropertySources().addLast(new ResourcePropertySource(
                                new ClassPathResource("application.properties")));
                    } catch (java.io.IOException exception) {
                        throw new IllegalStateException(exception);
                    }
                });
    }

    @Test
    void productionTrustsExactlyOneProxyHopAndIgnoresSpoofedLeftEntriesByDefault() {
        productionRunner().run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(ClientAddressResolver.class);
            MockHttpServletRequest request = new MockHttpServletRequest();
            request.setRemoteAddr("10.0.0.9");
            request.addHeader("X-Forwarded-For", "6.6.6.6, 203.0.113.50");
            // The hosted default needs no token: the claim headers are ignored while it is unset.
            request.addHeader(ClientAddressResolver.PROXY_TOKEN_HEADER, "guess");
            request.addHeader(ClientAddressResolver.CLIENT_IP_HEADER, "198.51.100.23");

            assertThat(context.getBean(ClientAddressResolver.class).resolve(request)).isEqualTo("203.0.113.50");
        });
    }

    @Test
    void productionHonoursTheConfiguredProxyToken() {
        productionRunner().withPropertyValues("SLUICE_PROXY_TOKEN=configured-token-0123456789-abcdefghijklmnop")
                .run(context -> {
                    MockHttpServletRequest request = new MockHttpServletRequest();
                    request.setRemoteAddr("10.0.0.9");
                    request.addHeader("X-Forwarded-For", "203.0.113.50");
                    request.addHeader(ClientAddressResolver.PROXY_TOKEN_HEADER,
                            "configured-token-0123456789-abcdefghijklmnop");
                    request.addHeader(ClientAddressResolver.CLIENT_IP_HEADER, "198.51.100.23");

                    assertThat(context.getBean(ClientAddressResolver.class).resolve(request))
                            .isEqualTo("198.51.100.23");
                });
    }

    @Test
    void productionDoesNotExposeThePrometheusEndpoint() {
        productionRunner().run(context -> assertThat(
                context.getEnvironment().getProperty("management.endpoints.web.exposure.include"))
                .isEqualTo("health,info"));
    }

    @Test
    void forwardedHeadersAreNeverAppliedByTheServer() {
        productionRunner().run(context -> assertThat(
                context.getEnvironment().getProperty("server.forward-headers-strategy")).isEqualTo("none"));
    }
}
