import { ApiError } from '@/api/client';
import type { Fetcher } from '@/api/queries';
import { API_URL, serverAuthHeaders } from '@/lib/server-session';

// A slow API must not hold the page: after this the server gives up and the browser fetches the data itself.
const SERVER_FETCH_TIMEOUT_MS = 3000;

/**
 * Server-only fetcher for prefetching console data: calls the API directly with the caller's session and selected
 * project, as the /api/backend proxy does for the browser. Never import it from a client component.
 */
export const serverFetch: Fetcher = async <T,>(endpoint: string): Promise<T> => {
  const headers = await serverAuthHeaders();
  if (!headers.Authorization) throw new ApiError('Not signed in', 401);
  const response = await fetch(`${API_URL}${endpoint}`, {
    headers: { accept: 'application/json', ...headers },
    cache: 'no-store',
    signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new ApiError(`The API answered ${response.status}`, response.status);
  return response.json() as Promise<T>;
};

/** Turns a page's searchParams prop into the URLSearchParams the browser would see for the same URL. */
export function toSearchParams(record: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(record)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(name, item);
  }
  return params;
}
