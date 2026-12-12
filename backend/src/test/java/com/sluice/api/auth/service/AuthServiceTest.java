package com.sluice.api.auth.service;

import com.sluice.api.auth.domain.User;
import com.sluice.api.auth.repository.UserRepository;
import com.sluice.api.project.domain.Project;
import com.sluice.api.project.domain.ProjectMember;
import com.sluice.api.project.repository.ProjectMemberRepository;
import com.sluice.api.project.repository.ProjectRepository;
import com.sluice.api.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AuthServiceTest {

    @Test
    void signupHashesPasswordAndCreatesOwnerProject() {
        UserRepository users = mock(UserRepository.class);
        ProjectRepository projects = mock(ProjectRepository.class);
        ProjectMemberRepository members = mock(ProjectMemberRepository.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        JwtService jwt = mock(JwtService.class);
        AuthTokenService tokens = mock(AuthTokenService.class);
        AuthAuditService audit = mock(AuthAuditService.class);
        when(users.findByEmailIgnoreCase("dev@example.com")).thenReturn(Optional.empty());
        when(passwords.encode("a-secure-password")).thenReturn("bcrypt-hash");
        when(users.save(any(User.class))).thenAnswer(call -> call.getArgument(0));
        when(projects.save(any(Project.class))).thenAnswer(call -> call.getArgument(0));
        when(members.save(any(ProjectMember.class))).thenAnswer(call -> call.getArgument(0));
        when(jwt.generateToken(any(UUID.class), org.mockito.ArgumentMatchers.anyLong())).thenReturn("jwt");

        AuthService.AuthResult result = new AuthService(users, projects, members, passwords, jwt, tokens, audit,
                mock(AuthEmailRequestDispatcher.class), false)
                .signup(" Dev@Example.com ", "a-secure-password", "Storefront");

        assertEquals("jwt", result.token());
        assertEquals("dev@example.com", result.user().email());
        assertEquals("OWNER", result.projects().get(0).role());
        verify(passwords).encode("a-secure-password");
        verify(members).save(any(ProjectMember.class));
    }

    @Test
    void loginRejectsWrongPassword() {
        UserRepository users = mock(UserRepository.class);
        ProjectRepository projects = mock(ProjectRepository.class);
        ProjectMemberRepository members = mock(ProjectMemberRepository.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        JwtService jwt = mock(JwtService.class);
        AuthTokenService tokens = mock(AuthTokenService.class);
        AuthAuditService audit = mock(AuthAuditService.class);
        User user = new User(UUID.randomUUID(), "dev@example.com", "hash", Instant.now());
        when(users.findByEmailIgnoreCase("dev@example.com")).thenReturn(Optional.of(user));
        when(passwords.matches("wrong-password", "hash")).thenReturn(false);

        assertThrows(BadCredentialsException.class, () ->
                new AuthService(users, projects, members, passwords, jwt, tokens, audit,
                        mock(AuthEmailRequestDispatcher.class), false)
                        .login("dev@example.com", "wrong-password"));
    }

    @Test
    void loginForAnUnknownEmailStillPaysForAPasswordHashCompare() {
        UserRepository users = mock(UserRepository.class);
        PasswordEncoder passwords = spy(new BCryptPasswordEncoder(4));
        AuthAuditService audit = mock(AuthAuditService.class);
        when(users.findByEmailIgnoreCase("nobody@example.com")).thenReturn(Optional.empty());
        AuthService service = new AuthService(users, mock(ProjectRepository.class),
                mock(ProjectMemberRepository.class), passwords, mock(JwtService.class),
                mock(AuthTokenService.class), audit, mock(AuthEmailRequestDispatcher.class), false);

        BadCredentialsException rejection = assertThrows(BadCredentialsException.class,
                () -> service.login(" Nobody@Example.com ", "some-password-12", "client"));

        assertEquals("Invalid email or password", rejection.getMessage());
        // The comparison target is a real hash from the injected encoder, so the cost matches a genuine account.
        verify(passwords).matches(eq("some-password-12"), argThat((String hash) -> hash != null && hash.startsWith("$2")));
        verify(audit).record("login", "rejected", "nobody@example.com", "client");
    }

    @Test
    void meReportsVerificationStateAndWhetherItIsEnforced() {
        UUID unverifiedId = UUID.randomUUID();
        UUID verifiedId = UUID.randomUUID();
        UserRepository users = mock(UserRepository.class);
        User unverified = new User(unverifiedId, "new@example.com", "hash", Instant.now());
        User verified = new User(verifiedId, "old@example.com", "hash", Instant.now());
        verified.verify(Instant.now());
        when(users.findById(unverifiedId)).thenReturn(Optional.of(unverified));
        when(users.findById(verifiedId)).thenReturn(Optional.of(verified));
        PasswordEncoder passwords = mock(PasswordEncoder.class);

        AuthService enforcing = serviceWith(users, passwords, true);
        AuthService lenient = serviceWith(users, passwords, false);

        AuthService.MeResponse pending = enforcing.me(unverifiedId);
        assertFalse(pending.emailVerified());
        assertTrue(pending.emailVerificationRequired());
        AuthService.MeResponse done = enforcing.me(verifiedId);
        assertTrue(done.emailVerified());
        assertFalse(done.emailVerificationRequired());
        AuthService.MeResponse notEnforced = lenient.me(unverifiedId);
        assertFalse(notEnforced.emailVerified());
        assertFalse(notEnforced.emailVerificationRequired());
    }

    private AuthService serviceWith(UserRepository users, PasswordEncoder passwords, boolean requireVerifiedEmail) {
        return new AuthService(users, mock(ProjectRepository.class), mock(ProjectMemberRepository.class), passwords,
                mock(JwtService.class), mock(AuthTokenService.class), mock(AuthAuditService.class),
                mock(AuthEmailRequestDispatcher.class), requireVerifiedEmail);
    }

    @Test
    void recoveryDispatchesAccountLookupOffTheRequestPath() {
        UserRepository users = mock(UserRepository.class);
        ProjectRepository projects = mock(ProjectRepository.class);
        ProjectMemberRepository members = mock(ProjectMemberRepository.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        JwtService jwt = mock(JwtService.class);
        AuthTokenService tokens = mock(AuthTokenService.class);
        AuthAuditService audit = mock(AuthAuditService.class);
        AuthEmailRequestDispatcher dispatcher = mock(AuthEmailRequestDispatcher.class);

        new AuthService(users, projects, members, passwords, jwt, tokens, audit, dispatcher, false)
                .requestRecovery(" Dev@Example.com ", "client");

        verify(dispatcher).requestRecovery("dev@example.com");
        verify(audit).record("recovery_request", "accepted", "dev@example.com", "client");
        verifyNoInteractions(users);
    }
}
