// Which paths a signed-out visitor may open. Everything else is the console and needs a session cookie.
// Kept free of Next imports so the proxy and the unit tests can share it.
const PUBLIC_PATHS = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/verify-email/confirm',
]);

export function isPublicPath(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PUBLIC_PATHS.has(normalized);
}

export function requiresSignIn(pathname: string, hasSessionCookie: boolean): boolean {
  return !hasSessionCookie && !isPublicPath(pathname);
}
