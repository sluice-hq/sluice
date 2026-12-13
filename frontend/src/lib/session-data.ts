import { cookies } from 'next/headers';
import { cache } from 'react';
import { API_URL, PROJECT_COOKIE, SESSION_COOKIE, getPublicApiUrl, readBackendError, serverAuthHeaders } from '@/lib/server-session';

export type SessionResult =
  | { ok: true; body: Record<string, unknown> & { selectedProjectId?: string }; current?: string }
  | { ok: false; status: number; error: unknown };

/**
 * The signed-in user as GET /api/session returns it: who they are, their projects and the selected one. Shared by
 * that route and by the console layout, which prefetches it so the frame renders on the server.
 */
export async function readSession(signal?: AbortSignal): Promise<SessionResult> {
  const cookieStore = await cookies();
  if (!cookieStore.get(SESSION_COOKIE)?.value) {
    return { ok: false, status: 401, error: { detail: 'Not signed in.' } };
  }
  const response = await fetch(`${API_URL}/auth/me`, { headers: await serverAuthHeaders(), cache: 'no-store', signal });
  if (!response.ok) return { ok: false, status: response.status, error: await readBackendError(response) };

  const body = await response.json();
  const current = cookieStore.get(PROJECT_COOKIE)?.value;
  const selectedProjectId: string | undefined = body.projects.some((project: { id: string }) => project.id === current)
    ? current
    : body.projects[0]?.id;
  return { ok: true, body: { ...body, selectedProjectId, apiBaseUrl: getPublicApiUrl() }, current };
}

// Same limit as the data prefetch: a slow API must not hold the frame.
const SERVER_SESSION_TIMEOUT_MS = 3000;

// One read per request, shared by the layout and by a page that needs the selected project to prefetch its data.
const readOncePerRequest = cache(async () => {
  const result = await readSession(AbortSignal.timeout(SERVER_SESSION_TIMEOUT_MS));
  if (!result.ok) throw new Error(`Session unavailable (${result.status})`);
  return result.body;
});

/** Query function for the server prefetch of ['session']; a failure leaves the browser to fetch it. */
export async function serverSession() {
  return readOncePerRequest();
}
