import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Account helpers shared by the browser specs.
 *
 * Verification: the local stack (and CI) runs with `sluice.auth.require-verified-email=false`, so signing up
 * returns a usable session straight away and the verification link is never needed to reach the console. The
 * link itself is only held by the API's in-memory captured-email provider, which nothing outside the JVM can
 * read, so the verification-link flow is covered by `auth-states.spec.ts` and `golden-path.spec.ts` with
 * the confirm endpoint mocked. If a stack that requires verification is used, `signUp` fails with a clear
 * message instead of continuing with an unusable session.
 *
 * Rate limits: the API allows 5 sign-ups and 10 sign-ins per client address per 15 minutes, and every
 * dashboard request reaches it from the same address. Specs therefore share one seeded user (see
 * `seed.ts`) instead of signing up a user each.
 */

export const demoDir = resolve(process.cwd(), '..', 'demo');
export const DEFAULT_PASSWORD = 'browser-password-2026';

export interface Credentials { email: string; password: string; projectName: string }

export interface SessionInfo {
  user: { id: string; email: string };
  projects: Array<{ id: string; name: string; role: string }>;
  selectedProjectId: string;
  apiBaseUrl: string;
  emailVerificationRequired?: boolean;
}

export function sampleImage(): Buffer {
  return Buffer.from(readFileSync(resolve(demoDir, 'sample.png.base64'), 'utf8').trim(), 'base64');
}

export function uniqueCredentials(label = 'user'): Credentials {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return { email: `e2e-${label}-${suffix}@example.com`, password: DEFAULT_PASSWORD, projectName: `E2E ${label} ${suffix}` };
}

async function describeFailure(response: APIResponse): Promise<string> {
  const text = await response.text();
  const retryAfter = response.headers()['retry-after'];
  return `${response.status()} ${text}${retryAfter ? ` (Retry-After ${retryAfter}s: the API limits sign-ups and sign-ins per client address, wait or restart the stack)` : ''}`;
}

/** Signs up through the dashboard's own session endpoint; the response sets the session cookies on `request`. */
export async function signUp(request: APIRequestContext, credentials: Credentials): Promise<SessionInfo> {
  const response = await request.post('/api/session/signup', { data: credentials });
  if (!response.ok()) throw new Error(`Sign-up failed: ${await describeFailure(response)}`);
  return currentSession(request);
}

export async function currentSession(request: APIRequestContext): Promise<SessionInfo> {
  const response = await request.get('/api/session');
  if (!response.ok()) throw new Error(`Could not read the session: ${await describeFailure(response)}`);
  const session = await response.json() as SessionInfo;
  if (session.emailVerificationRequired) {
    throw new Error('This stack requires verified email addresses, and a verification link cannot be read in tests. Start it with SLUICE_REQUIRE_VERIFIED_EMAIL=false.');
  }
  return session;
}

export async function csrfToken(request: APIRequestContext): Promise<string> {
  const { cookies } = await request.storageState();
  const token = cookies.find((cookie) => cookie.name === 'sluice_csrf')?.value;
  if (!token) throw new Error('The session has no sluice_csrf cookie. Sign in first.');
  return decodeURIComponent(token);
}

/** Calls the authenticated dashboard proxy (`/api/backend/...`) the way the browser does, with the CSRF header. */
export async function backend(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  options: { data?: unknown; headers?: Record<string, string> } = {},
): Promise<APIResponse> {
  const headers = { ...(method === 'GET' ? {} : { 'X-Sluice-CSRF': await csrfToken(request) }), ...options.headers };
  return request.fetch(`/api/backend${path}`, { method, headers, data: options.data });
}

export async function expectOk(response: APIResponse, what: string): Promise<void> {
  if (!response.ok()) throw new Error(`${what} failed: ${await describeFailure(response)}`);
}

/** Signs in through the real login form and waits for the overview. */
export async function signInThroughForm(page: Page, credentials: Pick<Credentials, 'email' | 'password'>): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
}

/** Opens the account menu in the desktop rail and presses Sign out. */
export async function pressSignOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
}

/** Signs out through the rail's account menu (desktop) and waits for the login page. */
export async function signOutThroughShell(page: Page): Promise<void> {
  await pressSignOut(page);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}
