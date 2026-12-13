// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'sluice_session' ? { value: 'token' } : undefined) }),
}));

const fetchMock = vi.fn();
const context = (...path: string[]) => ({ params: Promise.resolve({ path }) });

async function load() {
  vi.resetModules();
  return import('./route');
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

describe('backend proxy', () => {
  it('hands the request signal to the upstream fetch, so a closed tab aborts it', async () => {
    fetchMock.mockResolvedValueOnce(new Response('[]'));
    const { GET } = await load();
    const abort = new AbortController();
    await GET(new NextRequest('http://localhost:3000/api/backend/assets', { signal: abort.signal }), context('assets'));
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
    abort.abort();
    expect(init.signal?.aborted).toBe(true);
  });

  it('passes the safe response headers and drops the rest', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429, headers: {
      'Content-Type': 'application/problem+json', 'Retry-After': '12', 'X-Request-Id': 'abc', ETag: '"v1"', 'Set-Cookie': 'x=y', Server: 'jetty',
    } }));
    const { GET } = await load();
    const response = await GET(new NextRequest('http://localhost:3000/api/backend/assets'), context('assets'));
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('12');
    expect(response.headers.get('x-request-id')).toBe('abc');
    expect(response.headers.get('etag')).toBe('"v1"');
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('server')).toBeNull();
  });

  it('returns a 502 problem document instead of throwing when the API is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    const { GET } = await load();
    const response = await GET(new NextRequest('http://localhost:3000/api/backend/assets'), context('assets'));
    expect(response.status).toBe(502);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    await expect(response.json()).resolves.toMatchObject({ code: 'upstream_unavailable' });
  });

  it('still refuses an unsafe method without CSRF protection, before calling the API', async () => {
    const { POST } = await load();
    const response = await POST(new NextRequest('http://localhost:3000/api/backend/assets', { method: 'POST', body: '{}' }), context('assets'));
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
