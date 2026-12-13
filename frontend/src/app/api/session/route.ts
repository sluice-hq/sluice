import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { CSRF_COOKIE, PROJECT_COOKIE, csrfCookieOptions, newCsrfToken, sessionCookieOptions } from '@/lib/server-session';
import { readSession } from '@/lib/session-data';

export async function GET() {
  const session = await readSession();
  if (!session.ok) return NextResponse.json(session.error, { status: session.status });

  const { selectedProjectId } = session.body;
  const result = NextResponse.json(session.body);
  if (selectedProjectId !== session.current && selectedProjectId) {
    result.cookies.set(PROJECT_COOKIE, selectedProjectId, sessionCookieOptions);
  }
  if (!(await cookies()).get(CSRF_COOKIE)?.value) {
    result.cookies.set(CSRF_COOKIE, newCsrfToken(), csrfCookieOptions);
  }
  return result;
}
