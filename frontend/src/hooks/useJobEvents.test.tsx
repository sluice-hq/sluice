import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Job } from '@/api/types';
import { reconnectDelay, useJobEvents } from '@/hooks/useJobEvents';

const encoder = new TextEncoder();

/** A controllable server-sent-event response: push() delivers one network chunk. */
function openStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  return {
    body,
    push: (chunk: string | Uint8Array) => controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk),
    close: () => controller.close(),
    fail: (error: unknown) => controller.error(error),
  };
}

type Stream = ReturnType<typeof openStream>;

const fetchMock = vi.fn();
let queryClient: QueryClient;
let invalidate: MockInstance<QueryClient['invalidateQueries']>;

function mockStreamResponse(stream: Stream, init: { ok?: boolean; status?: number } = {}) {
  fetchMock.mockImplementationOnce(async (_url: string, options: RequestInit) => {
    // Like a real fetch, tear the body down when the request is aborted.
    options.signal?.addEventListener('abort', () => {
      try { stream.fail(new DOMException('The operation was aborted.', 'AbortError')); } catch { /* already closed */ }
    });
    return { ok: init.ok ?? true, status: init.status ?? 200, body: stream.body };
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client: queryClient }, children);
}

function signalOf(call = 0): AbortSignal {
  return (fetchMock.mock.calls[call][1] as RequestInit).signal as AbortSignal;
}

function seedJob(id: string, status: Job['status'] = 'QUEUED') {
  const job: Job = { id, assetId: 'asset-1', status, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
  queryClient.setQueryData(['job', id], job);
}

const event = (payload: object) => `data: ${JSON.stringify(payload)}\n\n`;
const keysInvalidated = () => invalidate.mock.calls.map(([filters]) => (filters as { queryKey: unknown[] }).queryKey);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
});

afterEach(() => {
  // Unmount every hook, so no stream or reconnect timer outlives its test.
  cleanup();
  vi.useRealTimers();
  queryClient.clear();
});

/** Fake only the timers the hook's backoff uses, then flush promise callbacks. */
async function withFakeTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('subscription', () => {
  it('opens one event stream for the job with the SSE headers and no caching', async () => {
    mockStreamResponse(openStream());
    renderHook(() => useJobEvents('job-1', 'QUEUED'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/backend/jobs/job-1/events');
    expect(init.headers).toEqual({ Accept: 'text/event-stream' });
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('does not subscribe without a job id', () => {
    renderHook(() => useJobEvents(undefined, 'QUEUED'), { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['COMPLETED', 'FAILED', 'REVIEW_REQUIRED'])('does not subscribe when the run is already %s', (status) => {
    renderHook(() => useJobEvents('job-1', status), { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['QUEUED', 'RUNNING', 'RETRY_WAIT', undefined])('subscribes while the status is %s', async (status) => {
    mockStreamResponse(openStream());
    renderHook(() => useJobEvents('job-1', status), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('keeps the same stream when only the run status changes', async () => {
    mockStreamResponse(openStream());
    const { rerender } = renderHook(({ status }) => useJobEvents('job-1', status), { wrapper, initialProps: { status: 'QUEUED' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    rerender({ status: 'RUNNING' });
    rerender({ status: 'RETRY_WAIT' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signalOf(0).aborted).toBe(false);
  });

  it('opens a new stream, and closes the old one, when the job id changes', async () => {
    mockStreamResponse(openStream());
    mockStreamResponse(openStream());
    const { rerender } = renderHook(({ id }) => useJobEvents(id, 'RUNNING'), { wrapper, initialProps: { id: 'job-1' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    rerender({ id: 'job-2' });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(signalOf(0).aborted).toBe(true);
    expect(signalOf(1).aborted).toBe(false);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/backend/jobs/job-2/events');
  });

  it('stops the stream when the status prop becomes terminal', async () => {
    mockStreamResponse(openStream());
    const { rerender } = renderHook(({ status }) => useJobEvents('job-1', status), { wrapper, initialProps: { status: 'RUNNING' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    rerender({ status: 'COMPLETED' });
    expect(signalOf(0).aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('unmount', () => {
  it('aborts the request on unmount without logging an error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockStreamResponse(openStream());
    const { unmount } = renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(signalOf().aborted).toBe(false);
    unmount();
    expect(signalOf().aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('ignores data that arrives after unmount', async () => {
    const stream = openStream();
    mockStreamResponse(stream);
    seedJob('job-1');
    const { unmount } = renderHook(() => useJobEvents('job-1', 'QUEUED'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();
    expect(() => stream.push(event({ jobId: 'job-1', status: 'RUNNING' }))).toThrow();
    expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe('QUEUED');
  });
});

describe('event parsing', () => {
  async function start(status = 'QUEUED') {
    const stream = openStream();
    mockStreamResponse(stream);
    seedJob('job-1');
    const view = renderHook(() => useJobEvents('job-1', status), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    return { stream, ...view };
  }
  const cachedStatus = () => (queryClient.getQueryData(['job', 'job-1']) as Job).status;

  it('applies a complete event delivered in one chunk', async () => {
    const { stream } = await start();
    stream.push(event({ jobId: 'job-1', status: 'RUNNING', timestamp: '2026-02-02T10:00:00Z' }));
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
    expect((queryClient.getQueryData(['job', 'job-1']) as Job).updatedAt).toBe('2026-02-02T10:00:00Z');
  });

  it('applies several events delivered in one chunk, in order', async () => {
    const { stream } = await start();
    stream.push(event({ jobId: 'job-1', status: 'RUNNING' }) + event({ jobId: 'job-1', status: 'RETRY_WAIT' }));
    await waitFor(() => expect(cachedStatus()).toBe('RETRY_WAIT'));
    expect(invalidate.mock.calls.filter(([filters]) => (filters as { queryKey: unknown[] }).queryKey[0] === 'jobs')).toHaveLength(2);
  });

  it('reassembles an event split in the middle of the JSON', async () => {
    const { stream } = await start();
    const text = event({ jobId: 'job-1', status: 'RUNNING' });
    stream.push(text.slice(0, 18));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cachedStatus()).toBe('QUEUED');
    stream.push(text.slice(18));
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });

  it('reassembles an event whose blank-line terminator is split across chunks', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\n');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cachedStatus()).toBe('QUEUED');
    stream.push('\n');
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });

  it('accepts CRLF line endings', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\n\r\n');
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });

  it('applies an event whose CRLF is split between the carriage return and the line feed', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\n\r');
    stream.push('\n');
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });

  it('applies the event after a split CRLF as its own event', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\n\r');
    stream.push('\n');
    stream.push('data: {"jobId":"job-1","status":"RETRY_WAIT"}\n\n');
    await waitFor(() => expect(cachedStatus()).toBe('RETRY_WAIT'));
    expect(invalidate.mock.calls.filter(([filters]) => (filters as { queryKey: unknown[] }).queryKey[0] === 'jobs')).toHaveLength(2);
  });

  it('decodes a multi-byte character split across chunks', async () => {
    const { stream } = await start();
    const bytes = encoder.encode('data: {"jobId":"job-1","status":"RUNNING","timestamp":"café"}\n\n');
    const cut = bytes.indexOf(0xc3) + 1;
    stream.push(bytes.slice(0, cut));
    stream.push(bytes.slice(cut));
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
    expect((queryClient.getQueryData(['job', 'job-1']) as Job).updatedAt).toBe('café');
  });

  it('accepts "data:" with no space and joins multiple data lines with a newline', async () => {
    const { stream } = await start();
    stream.push('data:{"jobId":"job-1",\ndata:"status":"RUNNING"}\n\n');
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });

  it('ignores comments, event names, ids and retry hints', async () => {
    const { stream } = await start();
    stream.push(': keep-alive\n\n');
    stream.push('event: status\nid: 7\nretry: 1000\ndata: {"jobId":"job-1","status":"RUNNING"}\n\n');
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });

  it('skips blocks without data and blocks with malformed JSON, and keeps reading', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { stream } = await start();
    stream.push('event: ping\n\n');
    stream.push('data: {not json}\n\n');
    stream.push('data:\n\n');
    stream.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('drops an event that is still unfinished when the stream ends', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\n');
    stream.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cachedStatus()).toBe('QUEUED');
  });

  it('treats a lone carriage return as a line break', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\r');
    await waitFor(() => expect(cachedStatus()).toBe('RUNNING'));
  });
});

describe('cache updates', () => {
  async function start() {
    const stream = openStream();
    mockStreamResponse(stream);
    seedJob('job-1');
    renderHook(() => useJobEvents('job-1', 'QUEUED'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    return stream;
  }

  it('updates status and updatedAt on the cached job, keeping its other fields', async () => {
    const stream = await start();
    stream.push(event({ jobId: 'job-1', status: 'RUNNING', timestamp: '2026-03-03T03:03:03Z' }));
    await waitFor(() => expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe('RUNNING'));
    expect(queryClient.getQueryData(['job', 'job-1'])).toEqual({
      id: 'job-1', assetId: 'asset-1', status: 'RUNNING', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-03-03T03:03:03Z',
    });
  });

  it('stamps the current time when the event has no timestamp', async () => {
    const stream = await start();
    const before = Date.now();
    stream.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    await waitFor(() => expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe('RUNNING'));
    const updatedAt = Date.parse((queryClient.getQueryData(['job', 'job-1']) as Job).updatedAt);
    expect(updatedAt).toBeGreaterThanOrEqual(before);
    expect(updatedAt).toBeLessThanOrEqual(Date.now());
  });

  it('does not create a cache entry when the job is not cached', async () => {
    const stream = openStream();
    mockStreamResponse(stream);
    renderHook(() => useJobEvents('job-1', 'QUEUED'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    stream.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(queryClient.getQueryData(['job', 'job-1'])).toBeUndefined();
  });

  it('ignores an event for a different job than the one the hook was given', async () => {
    const stream = await start();
    seedJob('other-job');
    stream.push(event({ jobId: 'other-job', status: 'FAILED' }));
    stream.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    await waitFor(() => expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe('RUNNING'));
    expect((queryClient.getQueryData(['job', 'other-job']) as Job).status).toBe('QUEUED');
    expect(keysInvalidated().filter((key) => key[0] === 'run')).toEqual([['run', 'job-1']]);
  });

  it('invalidates the lists, the run, the dashboard and the assets on every event', async () => {
    const stream = await start();
    stream.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(5));
    expect(keysInvalidated()).toEqual([['jobs'], ['runs'], ['run', 'job-1'], ['dashboard'], ['assets']]);
  });
});

describe('terminal statuses', () => {
  async function start() {
    const stream = openStream();
    mockStreamResponse(stream);
    seedJob('job-1');
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    return stream;
  }

  it.each(['COMPLETED', 'FAILED', 'REVIEW_REQUIRED'])('applies %s, invalidates, then aborts the stream', async (status) => {
    const stream = await start();
    stream.push(event({ jobId: 'job-1', status }));
    await waitFor(() => expect(signalOf().aborted).toBe(true));
    expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe(status);
    expect(invalidate).toHaveBeenCalledTimes(5);
  });

  it('ignores events that were already in the same chunk after the terminal one', async () => {
    const stream = await start();
    stream.push(event({ jobId: 'job-1', status: 'COMPLETED' }) + event({ jobId: 'job-1', status: 'RUNNING' }));
    await waitFor(() => expect(signalOf().aborted).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe('COMPLETED');
    expect(invalidate).toHaveBeenCalledTimes(5);
  });

  it('keeps the stream open for non-terminal statuses', async () => {
    const stream = await start();
    stream.push(event({ jobId: 'job-1', status: 'RETRY_WAIT' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(signalOf().aborted).toBe(false);
  });

  it('does not reconnect after a terminal status, even when the server then closes the stream', async () => {
    const stream = await start();
    await withFakeTimers();
    stream.push(event({ jobId: 'job-1', status: 'COMPLETED' }));
    await advance(0);
    expect(signalOf().aborted).toBe(true);
    expect(() => stream.close()).toThrow(); // already torn down by the abort
    await advance(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('reconnecting', () => {
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

  it('reconnects after the server closes the stream before a terminal status', async () => {
    await withFakeTimers();
    const first = openStream();
    mockStreamResponse(first);
    mockStreamResponse(openStream());
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    first.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    first.close();
    await advance(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(signalOf(1).aborted).toBe(false);
  });

  it('backs off 1s, 2s, 4s ... and caps the delay at 30s', async () => {
    quiet();
    await withFakeTimers();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    let calls = 1;
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      await advance(delay - 1);
      expect(fetchMock, `before ${delay}ms`).toHaveBeenCalledTimes(calls);
      await advance(1);
      calls += 1;
      expect(fetchMock, `after ${delay}ms`).toHaveBeenCalledTimes(calls);
    }
  });

  it('starts the backoff over once a connection has delivered an event', async () => {
    quiet();
    await withFakeTimers();
    const healthy = openStream();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    mockStreamResponse(healthy);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    await advance(1_000); // second attempt, the healthy one
    expect(fetchMock).toHaveBeenCalledTimes(2);
    healthy.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    healthy.close();
    await advance(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1); // 1s again, not 2s
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('waits for the delay in a server retry hint instead of the backoff', async () => {
    await withFakeTimers();
    const first = openStream();
    mockStreamResponse(first);
    mockStreamResponse(openStream());
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    first.push('retry: 5000\n\n');
    first.push(event({ jobId: 'job-1', status: 'RUNNING' }));
    first.close();
    await advance(4_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries after an error response such as 503, and logs it once', async () => {
    const consoleError = quiet();
    await withFakeTimers();
    mockStreamResponse(openStream(), { ok: false, status: 503 });
    mockStreamResponse(openStream(), { ok: false, status: 503 });
    mockStreamResponse(openStream());
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    expect(consoleError).toHaveBeenCalledTimes(1);
    const [label, error] = consoleError.mock.calls[0];
    expect(label).toBe('SSE Error:');
    expect((error as Error).message).toBe('SSE request failed with status 503');
    await advance(1_000);
    await advance(2_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 404])('gives up on a %s answer instead of retrying', async (status) => {
    const consoleError = quiet();
    await withFakeTimers();
    mockStreamResponse(openStream(), { ok: false, status });
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('retries when the stream breaks mid-read', async () => {
    const consoleError = quiet();
    await withFakeTimers();
    const stream = openStream();
    mockStreamResponse(stream);
    mockStreamResponse(openStream());
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    stream.fail(new TypeError('network error'));
    await advance(0);
    expect(consoleError).toHaveBeenCalledWith('SSE Error:', expect.any(TypeError));
    await advance(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops waiting to reconnect when the component unmounts', async () => {
    quiet();
    await withFakeTimers();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { unmount } = renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await advance(0);
    unmount();
    await advance(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops waiting to reconnect once the status prop turns terminal', async () => {
    quiet();
    await withFakeTimers();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { rerender } = renderHook(({ status }) => useJobEvents('job-1', status), { wrapper, initialProps: { status: 'RUNNING' } });
    await advance(0);
    rerender({ status: 'COMPLETED' });
    await advance(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('computes the documented delays', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 40].map(reconnectDelay)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000]);
  });
});

describe('failures', () => {
  it('logs "SSE Error:" when the response has no body', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, body: null });
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await waitFor(() => expect(consoleError).toHaveBeenCalledTimes(1));
  });

  it('logs "SSE Error:" when the network request rejects', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith('SSE Error:', expect.any(TypeError)));
  });
});
