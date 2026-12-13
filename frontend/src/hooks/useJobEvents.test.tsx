import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Job } from '@/api/types';
import { useJobEvents } from '@/hooks/useJobEvents';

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
  queryClient.clear();
});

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

  it('QUIRK: a status change re-subscribes, aborting the old request and opening a new one', async () => {
    const first = openStream();
    const second = openStream();
    mockStreamResponse(first);
    mockStreamResponse(second);
    const { rerender } = renderHook(({ status }) => useJobEvents('job-1', status), { wrapper, initialProps: { status: 'QUEUED' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    rerender({ status: 'RUNNING' });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(signalOf(0).aborted).toBe(true);
    expect(signalOf(1).aborted).toBe(false);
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

  it('QUIRK: a CRLF split between the carriage return and the line feed is not normalised, so the event stalls', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\n\r');
    stream.push('\n');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(cachedStatus()).toBe('QUEUED');
  });

  it('QUIRK: the event after a stalled CRLF split is merged with it and both are dropped as invalid JSON', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\n\r');
    stream.push('\n');
    stream.push('data: {"jobId":"job-1","status":"RETRY_WAIT"}\n\n');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(cachedStatus()).toBe('QUEUED');
    expect(invalidate).not.toHaveBeenCalled();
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

  it('QUIRK: an event at the very end of the stream with no blank line after it is dropped', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\n');
    stream.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cachedStatus()).toBe('QUEUED');
  });

  it('QUIRK: a lone carriage return is not treated as a line break', async () => {
    const { stream } = await start();
    stream.push('data: {"jobId":"job-1","status":"RUNNING"}\r\r');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cachedStatus()).toBe('QUEUED');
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

  it('does not create a cache entry for a job that is not cached', async () => {
    const stream = await start();
    stream.push(event({ jobId: 'other-job', status: 'RUNNING' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(queryClient.getQueryData(['job', 'other-job'])).toBeUndefined();
  });

  it('QUIRK: applies the job id inside the event, not the id the hook was given', async () => {
    const stream = await start();
    seedJob('other-job');
    stream.push(event({ jobId: 'other-job', status: 'FAILED' }));
    await waitFor(() => expect((queryClient.getQueryData(['job', 'other-job']) as Job).status).toBe('FAILED'));
    expect((queryClient.getQueryData(['job', 'job-1']) as Job).status).toBe('QUEUED');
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

  it('QUIRK: does not reconnect when the server closes the stream before a terminal status', async () => {
    const stream = await start();
    stream.close();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('failures', () => {
  it('logs "SSE Error:" with the status when the response is not ok, and does not retry', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockStreamResponse(openStream(), { ok: false, status: 503 });
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await waitFor(() => expect(consoleError).toHaveBeenCalledTimes(1));
    const [label, error] = consoleError.mock.calls[0];
    expect(label).toBe('SSE Error:');
    expect((error as Error).message).toBe('SSE request failed with status 503');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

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

  it('logs "SSE Error:" when the stream breaks mid-read', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stream = openStream();
    mockStreamResponse(stream);
    renderHook(() => useJobEvents('job-1', 'RUNNING'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    stream.fail(new TypeError('network error'));
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith('SSE Error:', expect.any(TypeError)));
  });
});
