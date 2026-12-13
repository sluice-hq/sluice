import { describe, expect, it } from 'vitest';
import { isPublicPath, requiresSignIn } from '@/lib/route-access';

describe('isPublicPath', () => {
  it.each(['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/verify-email/confirm'])(
    '%s is public', (path) => expect(isPublicPath(path)).toBe(true),
  );

  it.each(['/app', '/assets', '/assets/upload', '/assets/abc', '/jobs', '/jobs/abc', '/pipelines', '/processors', '/governance', '/settings', '/quick-start'])(
    '%s is the console', (path) => expect(isPublicPath(path)).toBe(false),
  );

  it('ignores a trailing slash', () => {
    expect(isPublicPath('/login/')).toBe(true);
    expect(isPublicPath('/app/')).toBe(false);
  });

  it('does not treat a longer path under a public one as public', () => {
    expect(isPublicPath('/login/anything')).toBe(false);
    expect(isPublicPath('/verify-email/confirm/extra')).toBe(false);
  });

  it('treats unknown paths as the console, so a new page is protected by default', () => {
    expect(isPublicPath('/brand-new-page')).toBe(false);
  });
});

describe('requiresSignIn', () => {
  it('sends a signed-out visitor away from the console only', () => {
    expect(requiresSignIn('/app', false)).toBe(true);
    expect(requiresSignIn('/jobs/abc', false)).toBe(true);
    expect(requiresSignIn('/login', false)).toBe(false);
    expect(requiresSignIn('/', false)).toBe(false);
  });

  it('lets anyone with a session cookie through', () => {
    expect(requiresSignIn('/app', true)).toBe(false);
    expect(requiresSignIn('/login', true)).toBe(false);
  });
});
