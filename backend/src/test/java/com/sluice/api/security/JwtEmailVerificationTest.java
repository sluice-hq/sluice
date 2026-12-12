package com.sluice.api.security;

import com.sluice.api.auth.domain.ProjectContext;
import com.sluice.api.auth.domain.User;
import com.sluice.api.auth.repository.UserRepository;
import com.sluice.api.project.repository.ProjectMemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class JwtEmailVerificationTest {
    private final JwtService jwt = new JwtService(
            "unit-test-jwt-secret-that-is-at-least-thirty-two-bytes-long", 60_000);

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void unverifiedUserIsAuthenticatedButMarkedWhenVerificationIsEnforced() throws Exception {
        Authentication authentication = authenticate(unverifiedUser(), true);

        assertNotNull(authentication);
        assertTrue(authentication.isAuthenticated());
        assertTrue(JwtAuthenticationFilter.isEmailUnverified(authentication));
        assertEquals(List.of(JwtAuthenticationFilter.EMAIL_UNVERIFIED_AUTHORITY),
                authentication.getAuthorities().stream().map(Object::toString).toList());
        ProjectContext context = (ProjectContext) authentication.getPrincipal();
        assertFalse(context.isMachine());
    }

    @Test
    void verifiedUserCarriesNoRestriction() throws Exception {
        User user = unverifiedUser();
        user.verify(Instant.now());

        Authentication authentication = authenticate(user, true);

        assertNotNull(authentication);
        assertFalse(JwtAuthenticationFilter.isEmailUnverified(authentication));
        assertTrue(authentication.getAuthorities().isEmpty());
    }

    @Test
    void unverifiedUserCarriesNoRestrictionWhenVerificationIsNotEnforced() throws Exception {
        Authentication authentication = authenticate(unverifiedUser(), false);

        assertNotNull(authentication);
        assertFalse(JwtAuthenticationFilter.isEmailUnverified(authentication));
        assertTrue(authentication.getAuthorities().isEmpty());
    }

    @Test
    void machineAuthenticationIsNeverRestricted() {
        Authentication machine = new UsernamePasswordAuthenticationToken(
                new ProjectContext(UUID.randomUUID(), null, true), null, List.of());

        assertFalse(JwtAuthenticationFilter.isEmailUnverified(machine));
        assertFalse(JwtAuthenticationFilter.isEmailUnverified(null));
    }

    private User unverifiedUser() {
        return new User(UUID.randomUUID(), "dev@example.com", "hash", Instant.now());
    }

    private Authentication authenticate(User user, boolean requireVerifiedEmail) throws Exception {
        UserRepository users = mock(UserRepository.class);
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(
                jwt, mock(ProjectMemberRepository.class), users, requireVerifiedEmail);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer " + jwt.generateToken(user.getId(), user.getSessionVersion()));

        filter.doFilter(request, new MockHttpServletResponse(), (ignoredRequest, ignoredResponse) -> {});

        return SecurityContextHolder.getContext().getAuthentication();
    }
}
