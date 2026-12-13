import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, BASE_URL, fetchApi, mergeHeaders } from '@/api/client';

const fetchMock = vi.fn();

function respond(body: string | null, init: ResponseInit = {}) {
  fetchMock.mockResolvedValueOnce(new Response(body, init));
}

async function failure(): Promise<ApiError> {
  try {
    await fetchApi('/x');
  } catch (error) {
    return error as ApiError;
  }
  throw new Error('fetchApi unexpectedly succeeded');
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'sluice_csrf=csrf-token; path=/';
});

afterEach(() => {
  document.cookie = 'sluice_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('fetchApi request', () => {
  it('prefixes the endpoint with the dashboard proxy path', async () => {
    respond('{"ok":true}');
    await fetchApi('/assets?page=0');
    expect(BASE_URL).toBe('/api/backend');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/backend/assets?page=0');
  });

  it('sends JSON content type and no CSRF header on GET', async () => {
    respond('{}');
    await fetchApi('/dashboard');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('adds the CSRF header on unsafe methods and passes the other options through', async () => {
    respond('{}');
    await fetchApi('/projects', { method: 'POST', body: '{"name":"p"}' });
    const init = fetchMock.mock.calls[0][1];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"name":"p"}');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Sluice-CSRF': 'csrf-token' });
  });

  it('merges caller headers, which win over the defaults', async () => {
    respond('{}');
    await fetchApi('/uploads', { method: 'POST', headers: { 'Idempotency-Key': 'k1', 'Content-Type': 'text/plain' } });
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'text/plain', 'X-Sluice-CSRF': 'csrf-token', 'Idempotency-Key': 'k1',
    });
  });

  it('merges a Headers instance passed as options.headers', async () => {
    respond('{}');
    await fetchApi('/x', { method: 'POST', headers: new Headers({ 'Idempotency-Key': 'k2' }) });
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'application/json', 'X-Sluice-CSRF': 'csrf-token', 'idempotency-key': 'k2',
    });
  });

  it('merges an array of header pairs passed as options.headers', async () => {
    respond('{}');
    await fetchApi('/x', { method: 'POST', headers: [['Idempotency-Key', 'k3'], ['Accept', 'application/json']] });
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'application/json', 'X-Sluice-CSRF': 'csrf-token', 'Idempotency-Key': 'k3', Accept: 'application/json',
    });
  });

  it('lets a caller override a default header whatever the casing or the form', async () => {
    respond('{}');
    await fetchApi('/x', { headers: new Headers({ 'content-type': 'text/plain' }) });
    respond('{}');
    await fetchApi('/x', { headers: [['CONTENT-TYPE', 'text/csv']] });
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'content-type': 'text/plain' });
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ 'CONTENT-TYPE': 'text/csv' });
  });
});

describe('mergeHeaders', () => {
  it('ignores missing sources and later sources win', () => {
    expect(mergeHeaders(undefined, { A: '1', B: '2' }, undefined, { a: '3' })).toEqual({ B: '2', a: '3' });
  });

  it('treats the three header forms alike', () => {
    expect(mergeHeaders({ 'X-A': '1' })).toEqual({ 'X-A': '1' });
    expect(mergeHeaders(new Headers({ 'X-A': '1' }))).toEqual({ 'x-a': '1' });
    expect(mergeHeaders([['X-A', '1']])).toEqual({ 'X-A': '1' });
  });
});

describe('fetchApi success', () => {
  it('returns the parsed JSON body', async () => {
    respond('{"id":"a1"}', { status: 200 });
    await expect(fetchApi('/x')).resolves.toEqual({ id: 'a1' });
  });

  it('returns an empty object for 204 No Content', async () => {
    respond(null, { status: 204 });
    await expect(fetchApi('/x', { method: 'DELETE' })).resolves.toEqual({});
  });

  it('returns an empty object when content-length is 0', async () => {
    respond('', { status: 200, headers: { 'content-length': '0' } });
    await expect(fetchApi('/x')).resolves.toEqual({});
  });

  it('QUIRK: a 200 with an empty body and no content-length rejects with a SyntaxError, not an ApiError', async () => {
    respond('', { status: 200 });
    const error = await fetchApi('/x').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SyntaxError);
  });
});

describe('fetchApi error handling', () => {
  it('throws ApiError carrying status, code and the problem detail as the message', async () => {
    respond(JSON.stringify({ detail: 'Pipeline not found', code: 'not_found' }), { status: 404 });
    const error = await failure();
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
    expect(error.status).toBe(404);
    expect(error.code).toBe('not_found');
    expect(error.message).toBe('Pipeline not found');
  });

  it('leaves code undefined when the problem has none', async () => {
    respond(JSON.stringify({ detail: 'Nope' }), { status: 400 });
    expect((await failure()).code).toBeUndefined();
  });

  it('uses the raw JSON text as the message when there is no detail', async () => {
    respond(JSON.stringify({ title: 'Bad', code: 'bad' }), { status: 400 });
    const error = await failure();
    expect(error.message).toBe('{"title":"Bad","code":"bad"}');
    expect(error.code).toBe('bad');
  });

  it('uses the raw JSON text as the message when the detail is empty', async () => {
    respond(JSON.stringify({ detail: '' }), { status: 400 });
    expect((await failure()).message).toBe('{"detail":""}');
  });

  it('uses a plain-text body as the message', async () => {
    respond('Bad gateway', { status: 502 });
    const error = await failure();
    expect(error.message).toBe('Bad gateway');
    expect(error.status).toBe(502);
    expect(error.code).toBeUndefined();
  });

  it('falls back to a generic message for an empty error body', async () => {
    respond('', { status: 500 });
    expect((await failure()).message).toBe('The request failed');
  });

  it('QUIRK: a JSON "null" body is reported as the literal text "null"', async () => {
    respond('null', { status: 500 });
    expect((await failure()).message).toBe('null');
  });

  it('propagates network failures untouched', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(fetchApi('/x')).rejects.toThrow('Failed to fetch');
  });

  it('does not retry', async () => {
    respond('', { status: 503 });
    await failure();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('ApiError', () => {
  it('exposes status and code as read-only constructor properties', () => {
    const error = new ApiError('boom', 418, 'teapot');
    expect(error.message).toBe('boom');
    expect(error.status).toBe(418);
    expect(error.code).toBe('teapot');
  });
});
