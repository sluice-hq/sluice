import { NextResponse, type NextRequest } from 'next/server';
import { requiresSignIn } from '@/lib/route-access';
import { SESSION_COOKIE } from '@/lib/server-session';

// Cookie presence only: no backend call. An expired or revoked session still gets through here and is caught
// by the console shell, which sends it to /login when /api/session answers 401.
export function proxy(request: NextRequest) {
  if (requiresSignIn(request.nextUrl.pathname, Boolean(request.cookies.get(SESSION_COOKIE)?.value))) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

// Skips /api, /_next and any path with a file extension (favicon.ico, public/ assets).
export const config = {
  matcher: ['/((?!api/|_next/|.*\\..*).*)'],
};
