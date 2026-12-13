// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { API_URL } from '@/lib/server-session';
import { forwardPublicAuth } from '@/lib/public-auth';

const fetchMock = vi.fn();

function request(body: string, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:3000/api/session/recovery', { method: 'POST', body, headers });
}

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => vi.unstubAllEnvs());

describe('forwardPublicAuth', () => {
  it('rejects cross-site browser requests before touching the backend', async () => {
    const response = await forwardPublicAuth(request('{}', { 'sec-fetch-site': 'cross-site', origin: 'https://attacker.example' }), '/recovery');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ status: 403, code: 'csrf_rejected', detail: 'The request must originate from Sluice.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the raw body to the auth endpoint as JSON, uncached', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"message":"sent"}', { status: 202 }));
    const response = await forwardPublicAuth(request('{"email":"a@b.co"}'), '/recovery');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_URL}/auth/recovery`);
    expect(init).toMatchObject({ method: 'POST', body: '{"email":"a@b.co"}', cache: 'no-store' });
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: 'sent' });
  });

  it('forwards the client address header', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}'));
    await forwardPublicAuth(request('{}', { 'x-forwarded-for': '7.7.7.7' }), '/recovery');
    expect(fetchMock.mock.calls[0][1].headers['X-Forwarded-For']).toBe('7.7.7.7');
  });

  it('returns an empty body unchanged with the backend status', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const response = await forwardPublicAuth(request('{}'), '/recovery');
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('maps a non-JSON success body to 502', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>proxy</html>', { status: 200 }));
    const response = await forwardPublicAuth(request('{}'), '/recovery');
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ detail: 'The account service returned an unexpected response.' });
  });

  it('passes backend errors through with their status and Retry-After, and nothing else', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"detail":"Slow down","code":"rate_limited"}', {
      status: 429, headers: { 'Retry-After': '42', 'Set-Cookie': 'x=y' },
    }));
    const response = await forwardPublicAuth(request('{}'), '/recovery');
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('42');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.json()).toEqual({ detail: 'Slow down', code: 'rate_limited' });
  });

  it('wraps a plain-text backend error as a detail', async () => {
    fetchMock.mockResolvedValueOnce(new Response('upstream exploded', { status: 500 }));
    const response = await forwardPublicAuth(request('{}'), '/reset');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ detail: 'upstream exploded' });
  });

  it('returns 503 when the backend cannot be reached', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    const response = await forwardPublicAuth(request('{}'), '/recovery');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ detail: 'The account service is unavailable. Please try again.' });
  });
});
