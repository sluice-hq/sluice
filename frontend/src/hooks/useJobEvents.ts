import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BASE_URL } from '@/api/client';
import { Job } from '@/api/types';
import { createSseParser } from '@/lib/sse';

const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'REVIEW_REQUIRED']);
// 4xx answers other than a rate limit will not change by asking again.
const PERMANENT_FAILURES = new Set([400, 401, 403, 404, 410]);

export const RECONNECT_BASE_MS = 1_000;
export const RECONNECT_MAX_MS = 30_000;
const SERVER_RETRY_MAX_MS = 60_000;

/** Delay before reconnect attempt number `failures` (0 for the first): 1s, 2s, 4s ... capped at 30s. */
export function reconnectDelay(failures: number): number {
  return Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(failures, 16));
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });
}

/**
 * Keeps one event stream open for a run and mirrors its status into the query cache. The stream is tied to the
 * job id, not to the status, so a status change never reconnects; it ends when the run reaches a terminal state,
 * when the status passed in is terminal, or on unmount. A dropped stream reconnects with capped exponential
 * backoff, or after the server's own `retry:` hint.
 */
export function useJobEvents(jobId: string | undefined, status?: string) {
  const queryClient = useQueryClient();
  const settled = status !== undefined && TERMINAL_STATUSES.has(status);

  useEffect(() => {
    if (!jobId || settled) return;

    const controller = new AbortController();
    const { signal } = controller;
    let failures = 0;
    let received = 0;
    let serverRetryMs: number | undefined;

    function apply(data: string): 'continue' | 'stop' {
      let parsed: { jobId: string; status: string; timestamp?: string };
      try {
        parsed = JSON.parse(data);
      } catch {
        return 'continue';
      }
      const { jobId: eventJobId, status: eventStatus, timestamp } = parsed;
      if (eventJobId !== jobId) return 'continue';
      received += 1;

      queryClient.setQueryData(['job', eventJobId], (oldData: Job | undefined) => {
        if (!oldData) return oldData;
        return { ...oldData, status: eventStatus, updatedAt: timestamp || new Date().toISOString() };
      });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['runs'] });
      queryClient.invalidateQueries({ queryKey: ['run', eventJobId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['assets'] });

      return TERMINAL_STATUSES.has(eventStatus) ? 'stop' : 'continue';
    }

    /** Reads one connection to its end. Returns true when the run finished and no reconnect is wanted. */
    async function readStream(): Promise<boolean> {
      const response = await fetch(`${BASE_URL}/jobs/${jobId}/events`, {
        headers: { Accept: 'text/event-stream' },
        cache: 'no-store',
        signal,
      });
      if (!response.ok || !response.body) {
        if (PERMANENT_FAILURES.has(response.status)) {
          console.error('SSE Error:', new Error(`SSE request failed with status ${response.status}`));
          return true;
        }
        throw new Error(`SSE request failed with status ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = createSseParser();
      try {
        while (!signal.aborted) {
          const { value, done } = await reader.read();
          if (done) return false;
          for (const message of parser.feed(decoder.decode(value, { stream: true }))) {
            if (message.retry !== undefined) serverRetryMs = Math.min(message.retry, SERVER_RETRY_MAX_MS);
            if (message.data && apply(message.data) === 'stop') return true;
          }
        }
        return true;
      } finally {
        reader.cancel().catch(() => undefined);
      }
    }

    async function run() {
      while (!signal.aborted) {
        const receivedBefore = received;
        let finished = false;
        let error: unknown;
        try {
          finished = await readStream();
        } catch (caught) {
          if (signal.aborted) return;
          error = caught;
        }
        if (finished || signal.aborted) break;

        // A connection that delivered an event was healthy; one that did not counts toward the backoff.
        const healthy = received > receivedBefore;
        if (healthy) failures = 0;
        if (error !== undefined && failures === 0) console.error('SSE Error:', error);
        const delay = serverRetryMs ?? reconnectDelay(failures);
        if (!healthy) failures += 1;
        await sleep(delay, signal);
      }
      // A terminal event ends the loop; make sure nothing is left open.
      controller.abort();
    }

    void run();
    return () => controller.abort();
  }, [jobId, settled, queryClient]);
}
