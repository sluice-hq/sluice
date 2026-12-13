import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CSRF_COOKIE, CSRF_HEADER, csrfFetch, csrfHeaders, hasSessionHint } from '@/lib/csrf';

function setCookies(...cookies: string[]) {
  // jsdom keeps one cookie per assignment; expire everything first so tests are isolated.
  document.cookie.split('; ').filter(Boolean).forEach((cookie) => {
    document.cookie = `${cookie.split('=')[0]}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  });
  cookies.forEach((cookie) => { document.cookie = `${cookie}; path=/`; });
}

describe('csrf constants', () => {
  it('uses the cookie and header names the server expects', () => {
    expect(CSRF_COOKIE).toBe('sluice_csrf');
    expect(CSRF_HEADER).toBe('X-Sluice-CSRF');
  });
});

describe('csrfHeaders', () => {
  beforeEach(() => setCookies('sluice_csrf=token-123'));
  afterEach(() => setCookies());

  it('returns no header for safe methods, case-insensitively, even when the cookie exists', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get', 'Head', 'options']) {
      expect(csrfHeaders(method)).toEqual({});
    }
  });

  it('treats a missing method as GET', () => {
    expect(csrfHeaders()).toEqual({});
  });

  it('returns the header for unsafe methods', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
      expect(csrfHeaders(method)).toEqual({ 'X-Sluice-CSRF': 'token-123' });
    }
  });

  it('returns no header when the cookie is absent', () => {
    setCookies('other=1');
    expect(csrfHeaders('POST')).toEqual({});
  });

  it('finds the cookie among others and decodes it', () => {
    setCookies('a=1', 'sluice_csrf=ab%2Fcd%3D', 'z=2');
    expect(csrfHeaders('POST')).toEqual({ 'X-Sluice-CSRF': 'ab/cd=' });
  });

  it('does not match a cookie that merely starts with the same letters', () => {
    setCookies('sluice_csrf_other=nope');
    expect(csrfHeaders('POST')).toEqual({});
  });

  it('returns an empty header value as no header', () => {
    setCookies('sluice_csrf=');
    // An empty value is falsy, so no header is sent.
    expect(csrfHeaders('POST')).toEqual({});
  });
});

describe('csrfFetch', () => {
  const fetchMock = vi.fn(async () => new Response('{}'));

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    setCookies('sluice_csrf=token-123');
  });
  afterEach(() => setCookies());

  function sentHeaders(): Headers {
    const init = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit];
    return init[1].headers as Headers;
  }

  it('adds the CSRF header to a POST and keeps the caller headers and body', async () => {
    await csrfFetch('/api/session/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"a":1}' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/session/logout');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(sentHeaders().get('X-Sluice-CSRF')).toBe('token-123');
    expect(sentHeaders().get('Content-Type')).toBe('application/json');
  });

  it('does not add the header to a GET', async () => {
    await csrfFetch('/api/session');
    expect(sentHeaders().has('X-Sluice-CSRF')).toBe(false);
  });

  it('overrides a caller-supplied CSRF header with the cookie value', async () => {
    await csrfFetch('/x', { method: 'DELETE', headers: { 'X-Sluice-CSRF': 'forged' } });
    expect(sentHeaders().get('X-Sluice-CSRF')).toBe('token-123');
  });

  it('QUIRK: sends the request without a header, rather than failing, when the cookie is missing', async () => {
    setCookies();
    await csrfFetch('/x', { method: 'POST' });
    expect(sentHeaders().has('X-Sluice-CSRF')).toBe(false);
  });
});

describe('hasSessionHint', () => {
  afterEach(() => setCookies());

  it('is true only while the CSRF cookie is present', () => {
    setCookies('other=1');
    expect(hasSessionHint()).toBe(false);
    setCookies('sluice_csrf=token-123');
    expect(hasSessionHint()).toBe(true);
  });
});
