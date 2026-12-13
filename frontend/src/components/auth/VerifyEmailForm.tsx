'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { errorBoxClass, emailPattern, inputClass, labelClass, linkClass, primaryButtonClass, statusBoxClass } from '@/components/auth/auth-ui';
import { csrfFetch, hasSessionHint } from '@/lib/csrf';
import { navigateWithReload } from '@/lib/navigation';

export function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const signupEmail = searchParams.get('email') ?? '';
  // What the user typed, or null until they type: then the sign-up address, then the signed-in account's.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [sessionEmail, setSessionEmail] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const email = typedEmail ?? (signupEmail || sessionEmail);
  const [message, setMessage] = useState(signupEmail ? 'We sent a verification link to this address. Check your inbox and follow the link to finish verification.' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Only ask when there may be a session; a signed-out visitor would just collect a 401.
    if (!hasSessionHint()) return;
    const controller = new AbortController();
    fetch('/api/session', { cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() as Promise<{ user?: { email?: string } }> : null))
      .then((session) => { if (session?.user?.email) setSessionEmail(session.user.email); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true); setError('');
    try {
      const response = await csrfFetch('/api/session/logout', { method: 'POST' });
      if (!response.ok) throw new Error();
      navigateWithReload('/login');
    } catch {
      setError('Could not sign out. Please try again.');
      setSigningOut(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = email.trim();
    if (!emailPattern.test(normalizedEmail)) {
      setError('Enter a valid email address.');
      setMessage('');
      return;
    }

    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/session/verification/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: normalizedEmail }) });
      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers.get('Retry-After');
          setError(retryAfter
            ? `Too many verification requests. Try again in ${retryAfter} seconds.`
            : 'Too many verification requests. Wait before trying again.');
          return;
        }
        throw new Error();
      }
      setMessage('If this address has an unverified Sluice account, we sent a verification link. Check your inbox and follow the link to finish verification.');
    } catch {
      setError('We could not send a verification message right now. Please try again shortly.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={submit} className="mt-8 space-y-5">
      {error && <div role="alert" className={errorBoxClass}>{error}</div>}
      {message && <div role="status" className={statusBoxClass}>{message}</div>}
      <div className="space-y-2">
        <label htmlFor="email" className={labelClass}>Email address</label>
        <input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setTypedEmail(event.target.value)} className={inputClass} />
      </div>
      <button type="submit" className={primaryButtonClass} disabled={busy} aria-busy={busy}>{busy ? 'Sending verification link…' : message ? 'Send another verification link' : 'Send verification link'}</button>
      {sessionEmail && (
        <p className="flex items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          Signed in as {sessionEmail}
          <button type="button" onClick={signOut} disabled={signingOut} aria-busy={signingOut} className={`${linkClass} disabled:opacity-50`}>Sign out</button>
        </p>
      )}
      <p className="text-center text-sm text-muted-foreground">Already verified? <Link className={linkClass} href="/app">Open dashboard</Link></p>
    </form>
  );
}
