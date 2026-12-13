import { csrfHeaders } from '@/lib/csrf';

export const BASE_URL = '/api/backend';

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Layers header sources onto a plain object, later sources winning. Accepts what `fetch` accepts: a plain object,
 * a `Headers` instance or an array of pairs. Names are matched case-insensitively and keep the casing of the
 * source that set them last.
 */
export function mergeHeaders(...sources: Array<HeadersInit | undefined>): Record<string, string> {
  const merged: Record<string, string> = {};
  const set = (name: string, value: string) => {
    const existing = Object.keys(merged).find((key) => key.toLowerCase() === name.toLowerCase());
    if (existing) delete merged[existing];
    merged[name] = value;
  };
  for (const source of sources) {
    if (!source) continue;
    const entries = source instanceof Headers
      ? [...source.entries()]
      : Array.isArray(source) ? source : Object.entries(source);
    for (const [name, value] of entries) set(name, String(value));
  }
  return merged;
}

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: mergeHeaders({ 'Content-Type': 'application/json' }, csrfHeaders(options.method), options.headers),
  });

  if (!response.ok) {
    const errorData = await response.text();
    let message = errorData || 'The request failed';
    let code: string | undefined;
    try {
      const problem = JSON.parse(errorData) as { detail?: string; code?: string };
      message = problem.detail || message;
      code = problem.code;
    } catch { /* Non-JSON error response. */ }
    throw new ApiError(message, response.status, code);
  }

  // Handle empty responses
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return {} as T;
  }

  return response.json();
}
