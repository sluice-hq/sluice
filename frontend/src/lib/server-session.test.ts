// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return import('@/lib/server-session');
}

function request(headers: Record<string, string> = {}, url = 'http://localhost:3000/api/session/login') {
  return new NextRequest(url, { method: 'POST', headers });
}

afterEach(() => vi.unstubAllEnvs());

describe('hasTrustedBrowserOrigin', () => {
  it('accepts same-origin and none fetch metadata', async () => {
    const { hasTrustedBrowserOrigin } = await load();
    expect(hasTrustedBrowserOrigin(request({ 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(hasTrustedBrowserOrigin(request({ 'sec-fetch-site': 'NONE' }))).toBe(true);
  });

  it('rejects cross-site and same-site fetch metadata', async () => {
    const { hasTrustedBrowserOrigin } = await load();
    expect(hasTrustedBrowserOrigin(request({ 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(hasTrustedBrowserOrigin(request({ 'sec-fetch-site': 'same-site' }))).toBe(false);
  });

  it('accepts a request with no Origin header (non-browser client)', async () => {
    const { hasTrustedBrowserOrigin } = await load();
    expect(hasTrustedBrowserOrigin(request())).toBe(true);
  });

  it('accepts only the request origin by default', async () => {
    const { hasTrustedBrowserOrigin } = await load();
    expect(hasTrustedBrowserOrigin(request({ origin: 'http://localhost:3000' }))).toBe(true);
    expect(hasTrustedBrowserOrigin(request({ origin: 'https://attacker.example' }))).toBe(false);
    expect(hasTrustedBrowserOrigin(request({ origin: 'not a url' }))).toBe(false);
  });

  it('also trusts the configured dashboard URL origin', async () => {
    const { hasTrustedBrowserOrigin } = await load({ SLUICE_DASHBOARD_URL: 'https://app.sluice.test/some/path' });
    expect(hasTrustedBrowserOrigin(request({ origin: 'https://app.sluice.test' }))).toBe(true);
    expect(hasTrustedBrowserOrigin(request({ origin: 'https://other.sluice.test' }))).toBe(false);
  });

  it('checks fetch metadata before the origin', async () => {
    const { hasTrustedBrowserOrigin } = await load();
    expect(hasTrustedBrowserOrigin(request({ origin: 'http://localhost:3000', 'sec-fetch-site': 'cross-site' }))).toBe(false);
  });
});

describe('hasValidCsrfToken', () => {
  it('requires the cookie and the header to be equal', async () => {
    const { hasValidCsrfToken } = await load();
    expect(hasValidCsrfToken(request({ cookie: 'sluice_csrf=abc', 'x-sluice-csrf': 'abc' }))).toBe(true);
    expect(hasValidCsrfToken(request({ cookie: 'sluice_csrf=abc', 'x-sluice-csrf': 'abd' }))).toBe(false);
    expect(hasValidCsrfToken(request({ cookie: 'sluice_csrf=abc', 'x-sluice-csrf': 'abcd' }))).toBe(false);
  });

  it('rejects when either side is missing', async () => {
    const { hasValidCsrfToken } = await load();
    expect(hasValidCsrfToken(request({ cookie: 'sluice_csrf=abc' }))).toBe(false);
    expect(hasValidCsrfToken(request({ 'x-sluice-csrf': 'abc' }))).toBe(false);
    expect(hasValidCsrfToken(request())).toBe(false);
  });
});

describe('forwardedClientHeaders', () => {
  it('returns nothing when the request carries no client address', async () => {
    const { forwardedClientHeaders } = await load();
    expect(forwardedClientHeaders(request())).toEqual({});
  });

  it('uses the last x-forwarded-for entry, the one added by the nearest proxy', async () => {
    const { forwardedClientHeaders } = await load({ SLUICE_PROXY_TOKEN: '' });
    expect(forwardedClientHeaders(request({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2 , 3.3.3.3' })))
      .toEqual({ 'X-Forwarded-For': '3.3.3.3' });
  });

  it('falls back to x-real-ip', async () => {
    const { forwardedClientHeaders } = await load({ SLUICE_PROXY_TOKEN: '' });
    expect(forwardedClientHeaders(request({ 'x-real-ip': ' 9.9.9.9 ' }))).toEqual({ 'X-Forwarded-For': '9.9.9.9' });
  });

  it('adds the client-ip and proxy-token headers only when a proxy token is configured', async () => {
    const { forwardedClientHeaders } = await load({ SLUICE_PROXY_TOKEN: ' secret ' });
    expect(forwardedClientHeaders(request({ 'x-forwarded-for': '4.4.4.4' }))).toEqual({
      'X-Forwarded-For': '4.4.4.4', 'X-Sluice-Client-IP': '4.4.4.4', 'X-Sluice-Proxy-Token': 'secret',
    });
  });
});

describe('backendResponseHeaders', () => {
  it('keeps only Retry-After', async () => {
    const { backendResponseHeaders } = await load();
    const headers = backendResponseHeaders(new Response('', { headers: { 'Retry-After': '30', 'Set-Cookie': 'a=b', 'X-Other': '1' } }));
    expect([...headers.keys()]).toEqual(['retry-after']);
    expect(headers.get('Retry-After')).toBe('30');
    expect([...backendResponseHeaders(new Response('')).keys()]).toEqual([]);
  });
});

describe('proxiedResponseHeaders', () => {
  it('passes only the safe headers and defaults the content type to JSON', async () => {
    const { proxiedResponseHeaders } = await load();
    const headers = proxiedResponseHeaders(new Response('', { headers: {
      'Retry-After': '30', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="a.png"',
      ETag: '"abc"', 'X-Request-Id': 'req-1', 'Set-Cookie': 'a=b', 'X-Powered-By': 'spring', 'Content-Type': 'image/png',
    } }));
    expect(Object.fromEntries(headers)).toEqual({
      'content-type': 'image/png', 'retry-after': '30', 'cache-control': 'no-store',
      'content-disposition': 'attachment; filename="a.png"', etag: '"abc"', 'x-request-id': 'req-1',
    });
    expect(proxiedResponseHeaders(new Response(null)).get('content-type')).toBe('application/json');
  });

  it('points a Location on the API host back at the dashboard proxy', async () => {
    const { proxiedResponseHeaders } = await load({ API_BASE_URL: 'http://api:8080/api/v1' });
    expect(proxiedResponseHeaders(new Response(null, { headers: { Location: 'http://api:8080/api/v1/pipelines/p1' } })).get('location'))
      .toBe('/api/backend/pipelines/p1');
    expect(proxiedResponseHeaders(new Response(null, { headers: { Location: 'https://elsewhere.example/x' } })).get('location'))
      .toBe('https://elsewhere.example/x');
  });
});

describe('upstreamUnavailable', () => {
  it('is a 502 problem document', async () => {
    const { upstreamUnavailable } = await load();
    const response = upstreamUnavailable();
    expect(response.status).toBe(502);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    await expect(response.json()).resolves.toMatchObject({ status: 502, code: 'upstream_unavailable' });
  });
});

describe('readBackendError', () => {
  it('returns parsed JSON, wraps plain text, and supplies a default for an empty body', async () => {
    const { readBackendError } = await load();
    await expect(readBackendError(new Response('{"detail":"x","code":"c"}'))).resolves.toEqual({ detail: 'x', code: 'c' });
    await expect(readBackendError(new Response('upstream down'))).resolves.toEqual({ detail: 'upstream down' });
    await expect(readBackendError(new Response(''))).resolves.toEqual({ detail: 'The backend request failed.' });
  });
});

describe('API URLs', () => {
  it('defaults to the local API and strips trailing slashes from the public URL', async () => {
    const defaults = await load({ API_BASE_URL: '', SLUICE_PUBLIC_API_BASE_URL: '', NEXT_PUBLIC_API_BASE_URL: '' });
    expect(defaults.API_URL).toBe('http://localhost:8080/api/v1');
    expect(defaults.getPublicApiUrl()).toBe('http://localhost:8080/api/v1');
    const custom = await load({ API_BASE_URL: 'http://api:8080/api/v1', SLUICE_PUBLIC_API_BASE_URL: 'https://api.sluice.test/api/v1///' });
    expect(custom.API_URL).toBe('http://api:8080/api/v1');
    expect(custom.getPublicApiUrl()).toBe('https://api.sluice.test/api/v1');
  });

  it('rewrites storage URLs from the public to the internal endpoint only when both are set', async () => {
    const unset = await load({ SLUICE_STORAGE_PUBLIC_BASE_URL: '', SLUICE_STORAGE_INTERNAL_BASE_URL: '' });
    expect(unset.getInternalStorageUrl('http://x/y')).toBe('http://x/y');
    const set = await load({
      SLUICE_STORAGE_PUBLIC_BASE_URL: 'http://localhost:10000/dev/',
      SLUICE_STORAGE_INTERNAL_BASE_URL: 'http://azurite:10000/dev',
    });
    expect(set.getInternalStorageUrl('http://localhost:10000/dev/c/b?sig=1')).toBe('http://azurite:10000/dev/c/b?sig=1');
    expect(() => set.getInternalStorageUrl('http://evil.example/c/b')).toThrow('does not match the configured public endpoint');
    const half = await load({ SLUICE_STORAGE_PUBLIC_BASE_URL: 'http://localhost:10000/dev', SLUICE_STORAGE_INTERNAL_BASE_URL: '' });
    expect(() => half.getInternalStorageUrl('http://localhost:10000/dev/c')).toThrow();
  });
});

describe('cookies and tokens', () => {
  it('issues unguessable url-safe CSRF tokens', async () => {
    const { newCsrfToken } = await load();
    const first = newCsrfToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newCsrfToken()).not.toBe(first);
  });

  it('marks the session cookie HttpOnly and the CSRF cookie script-readable and strict', async () => {
    const { sessionCookieOptions, csrfCookieOptions } = await load({ SLUICE_SECURE_COOKIES: 'false' });
    expect(sessionCookieOptions).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 86_400, secure: false });
    expect(csrfCookieOptions).toMatchObject({ httpOnly: false, sameSite: 'strict', path: '/', maxAge: 86_400 });
  });

  it('QUIRK: secure cookies follow SLUICE_SECURE_COOKIES first, then NODE_ENV', async () => {
    expect((await load({ SLUICE_SECURE_COOKIES: 'true' })).sessionCookieOptions.secure).toBe(true);
    expect((await load({ SLUICE_SECURE_COOKIES: 'false', NODE_ENV: 'production' })).sessionCookieOptions.secure).toBe(false);
    expect((await load({ SLUICE_SECURE_COOKIES: '', NODE_ENV: 'production' })).sessionCookieOptions.secure).toBe(true);
    expect((await load({ SLUICE_SECURE_COOKIES: 'yes', NODE_ENV: 'test' })).sessionCookieOptions.secure).toBe(false);
  });
});
